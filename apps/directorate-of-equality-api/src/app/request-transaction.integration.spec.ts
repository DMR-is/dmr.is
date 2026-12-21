/**
 * What a request leaves in the database when its client goes away, through the
 * real middleware, partner services, Sequelize configuration and PostgreSQL 16.
 *
 * The application has ONE pool connection and reaches PostgreSQL through
 * `PostgresProxy`, so "no stale statement" is read off the wire and not
 * inferred from an exception. `observer` is a separate, direct connection.
 */
import type { Response } from 'express'
import { generateCompany } from 'kennitala'
import { setTimeout as sleep } from 'node:timers/promises'
import { Client } from 'pg'
import { type ModelStatic, type Transaction } from 'sequelize'
import { Sequelize } from 'sequelize-typescript'

import {
  type INestApplication,
  InternalServerErrorException,
} from '@nestjs/common'
import { SchedulerRegistry } from '@nestjs/schedule'
import { Test } from '@nestjs/testing'

import { DMRSequelizeConfigService } from '@dmr.is/db'
import {
  IPartnerClientApplicationService,
  IPartnerClientService,
  PartnerClientApplicationModel,
  PartnerClientModel,
} from '@dmr.is/doe-modules/partner-client'
import {
  currentTransaction,
  deferred,
  type Handler,
  PostgresProxy,
  ProbeController,
  sendProbe,
  until,
} from '@dmr.is/shared-middleware/testing'

import { PublicRoute } from '../core/decorators/public-route.decorator'
import { AppModule } from './app.module'

/** From the client going away to its locks and pool slot being usable again. */
const CLEANUP_DEADLINE_MS = 5_000

const ADMIN_ID = '11111111-1111-4111-8111-111111111111'
const APPLICATION_ID = '22222222-2222-4222-8222-222222222222'
const NATIONAL_ID = generateCompany(new Date('2001-01-01'))

PublicRoute('integration test probe')(ProbeController)

describe('request transaction on PostgreSQL', () => {
  let app: INestApplication
  let proxy: PostgresProxy
  let observer: Client
  /**
   * Holds locks in the application's way. Not `observer`: PostgreSQL caches
   * `pg_stat_activity` for the length of a transaction.
   */
  let blocker: Client
  let sequelize: Sequelize
  let applications: IPartnerClientApplicationService
  let clients: IPartnerClientService
  let cleanups: Array<() => unknown>
  /** Sent by the next new connection instead of its first statement of setup. */
  let sabotage: string | undefined

  /** Commit effect registered on the root of the request under test. */
  let commitEffect: jest.Mock

  const rows = async <T>(sql: string): Promise<Array<T>> =>
    (await observer.query(sql)).rows as Array<T>

  const state = async () =>
    (
      await rows(`
        SELECT
          (SELECT string_agg(status::text, ',') FROM doe_partner_client_application) AS status,
          (SELECT count(*)::int FROM doe_partner_client) AS clients,
          (SELECT count(*)::int FROM doe_partner_client_application a
             JOIN doe_partner_client c ON c.id = a.partner_client_id) AS linked,
          (SELECT count(*)::int FROM doe_partner_client_application
             WHERE decided_at IS NOT NULL) AS decided,
          (SELECT string_agg(decided_by_user_id::text, ',')
             FROM doe_partner_client_application) AS "decidedBy",
          (SELECT coalesce(string_agg(owner, ',' ORDER BY owner), '') FROM marker) AS markers
      `)
    )[0]

  const PENDING = {
    status: 'PENDING',
    clients: 0,
    linked: 0,
    decided: 0,
    decidedBy: null,
    markers: '',
  }
  const APPROVED = {
    status: 'APPROVED',
    clients: 1,
    linked: 1,
    decided: 1,
    decidedBy: ADMIN_ID,
    markers: '',
  }
  const EMPTY = { ...PENDING, status: null }

  const backend = async (pid: number) =>
    (
      await rows<{ state: string; open: boolean; waiting: boolean }>(
        `SELECT state, xact_start IS NOT NULL AS open, wait_event_type = 'Lock' AS waiting
           FROM pg_stat_activity WHERE pid = ${pid}`,
      )
    )[0]

  /** The session rolled back, or no longer exists. */
  const released = async (pid: number) => {
    const session = await backend(pid)
    return !session || !session.open
  }

  const lastPid = () => proxy.statements[proxy.statements.length - 1].pid

  const approve = () =>
    applications.approve({ id: APPLICATION_ID, actorUserId: ADMIN_ID })
  const submit = () =>
    applications.submit({
      nationalId: NATIONAL_ID,
      name: 'Fixture ehf.',
      payrollSystemName: 'Payroll',
      submittedByNationalId: '0000000000',
    })
  const createDirectly = () =>
    clients.create({
      nationalId: NATIONAL_ID,
      name: 'Fixture ehf.',
      actorUserId: ADMIN_ID,
    })

  const send = (work: Handler, effect: () => void = commitEffect) =>
    sendProbe(app, work, effect)

  /** A whole request of its own, which needs the single pool connection. */
  const anotherRequest = async () => {
    let pid = 0
    const committed = deferred()
    const other = send(async () => {
      await sequelize.query('SELECT 1 AS another_request')
      pid = lastPid()
    }, committed.resolve)
    expect(await other.answered).toBe(201)
    await committed.promise
    return pid
  }

  const pauseAt = (
    model: ModelStatic<never>,
    hook: 'beforeCreate' | 'afterCreate' | 'afterUpdate',
  ) => {
    const reached = deferred()
    const resume = deferred()
    const remove = () => model.removeHook(hook, 'pause')
    model.addHook(hook, 'pause', async () => {
      remove()
      reached.resolve()
      await resume.promise
    })
    cleanups.push(remove, resume.resolve)
    return { reached: reached.promise, resume: () => resume.resolve() }
  }

  /** Someone else's transaction, on the connection the request gave back. */
  const borrow = async () => {
    const borrower = await sequelize.transaction()
    cleanups.push(() => borrower.rollback().catch(() => undefined))
    await sequelize.query("INSERT INTO marker VALUES ('borrower')", {
      transaction: borrower,
    })
    return { borrower, pid: lastPid() }
  }

  const statementsFrom = (index: number) => proxy.statements.slice(index)

  const pool = () =>
    (
      sequelize.connectionManager as unknown as {
        pool: { waiting: number; destroyAllNow: () => Promise<void> }
      }
    ).pool

  /** A request has reached the pool and waits for its only connection. */
  const requestQueued = () => until(() => pool().waiting === 1)

  /** Every session PostgreSQL has for the application. */
  const appSessions = async () =>
    (
      await rows<{ pid: number }>(`
        SELECT pid FROM pg_stat_activity
        WHERE backend_type = 'client backend'
          AND pid <> pg_backend_pid()
          AND client_port IS NOT NULL
          AND application_name <> 'test'`)
    ).map(({ pid }) => pid)

  beforeAll(async () => {
    const direct = {
      host: process.env.DB_HOST as string,
      port: Number(process.env.DB_PORT),
    }
    proxy = await PostgresProxy.start(direct)
    const credentials = {
      ...direct,
      user: process.env.DB_USER,
      password: process.env.DB_PASS,
      database: process.env.DB_NAME,
      application_name: 'test',
    }
    observer = new Client(credentials)
    blocker = new Client(credentials)
    await observer.connect()
    await blocker.connect()
    await observer.query('CREATE TABLE marker (owner text NOT NULL)')
    await observer.query(
      `INSERT INTO doe_user (id, national_id, first_name, last_name, email, role)
       VALUES ('${ADMIN_ID}', '0000000000', 'Test', 'Admin', 'admin@example.test', 'ADMIN')`,
    )

    const createOptions =
      DMRSequelizeConfigService.prototype.createSequelizeOptions
    jest
      .spyOn(DMRSequelizeConfigService.prototype, 'createSequelizeOptions')
      .mockImplementation(function (this: DMRSequelizeConfigService) {
        const options = createOptions.call(this)
        return {
          ...options,
          port: proxy.port,
          pool: { ...options.pool, max: 1 },
          hooks: {
            afterConnect: async (connection, config) => {
              if (sabotage) {
                const client = connection as { query?: unknown }
                const query = (connection as Client).query.bind(connection)
                const sql = sabotage
                sabotage = undefined
                client.query = () => {
                  delete client.query
                  return query(sql)
                }
              }
              await options.hooks?.afterConnect?.(connection, config)
            },
          },
        }
      })

    const module = await Test.createTestingModule({
      imports: [AppModule],
      controllers: [ProbeController],
    }).compile()
    app = module.createNestApplication()
    await app.listen(0, '127.0.0.1')

    // Scheduled tasks would compete for the single connection.
    app
      .get(SchedulerRegistry)
      .getCronJobs()
      .forEach((job) => job.stop())

    sequelize = app.get(Sequelize)
    applications = app.get(IPartnerClientApplicationService, { strict: false })
    clients = app.get(IPartnerClientService, { strict: false })
  }, 60_000)

  afterAll(async () => {
    await app?.close()
    await observer?.end()
    await blocker?.end()
    await proxy?.stop()
  })

  beforeEach(async () => {
    cleanups = []
    sabotage = undefined
    commitEffect = jest.fn()
    jest.spyOn(console, 'warn').mockImplementation(() => undefined)
    await observer.query(
      'TRUNCATE doe_partner_client, doe_partner_client_application, marker CASCADE',
    )
    await observer.query(
      `INSERT INTO doe_partner_client_application
         (id, national_id, name, payroll_system_name, submitted_by_national_id)
       VALUES ('${APPLICATION_ID}', '${NATIONAL_ID}', 'Fixture ehf.', 'Payroll', '0000000000')`,
    )
  })

  afterEach(async () => {
    await blocker.query('ROLLBACK')
    for (const cleanup of cleanups) await cleanup()
  })

  const withoutApplication = () =>
    observer.query('TRUNCATE doe_partner_client_application CASCADE')

  describe('when the response finishes', () => {
    it('commits the approval and runs the root hook once', async () => {
      const sent = send(approve)

      expect(await sent.answered).toBe(201)
      await anotherRequest()

      expect(await state()).toEqual(APPROVED)
      expect(commitEffect).toHaveBeenCalledTimes(1)
    })

    it('rolls back the approval on an error response', async () => {
      const sent = send(async () => {
        await approve()
        throw new InternalServerErrorException()
      })

      expect(await sent.answered).toBe(500)
      await until(() => released(lastPid()))

      expect(await state()).toEqual(PENDING)
      expect(commitEffect).not.toHaveBeenCalled()
    })

    it('lets a COMMIT in progress settle when the client closes', async () => {
      const commit = proxy.hold(/^COMMIT/)
      cleanups.push(commit.release)
      const from = proxy.statements.length
      const sent = send(approve)

      // The response is out, and `agent: false` closes the socket behind it.
      expect(await sent.answered).toBe(201)
      await commit.reached
      const pid = lastPid()
      await sent.closed
      const waiting = send(() => sequelize.query('SELECT 1'), jest.fn())
      await requestQueued()
      await sleep(300)

      expect(await backend(pid)).toMatchObject({ open: true })
      expect(waiting.calls()).toBe(0)

      commit.release()
      expect(await waiting.answered).toBe(201)
      expect(await state()).toEqual(APPROVED)
      expect(commitEffect).toHaveBeenCalledTimes(1)
      expect(
        statementsFrom(from).filter(({ sql }) => /^ROLLBACK/.test(sql)),
      ).toEqual([])
    })

    it('rejects work that continues after the commit instead of autocommitting it', async () => {
      const resume = deferred()
      const late = deferred<Array<string>>()
      const sent = send(async () => {
        void (async () => {
          await resume.promise
          late.resolve(
            await outcomes([
              () => sequelize.query("INSERT INTO marker VALUES ('late')"),
            ]),
          )
        })()
      })
      expect(await sent.answered).toBe(201)
      await until(() => released(lastPid()))

      resume.resolve()

      expect(await late.promise).toEqual(['rejected'])
      expect(await state()).toEqual(PENDING)
    })
  })

  const outcomes = async (work: Array<() => Promise<unknown>>) => {
    const results: Array<string> = []
    for (const item of work) {
      results.push(
        await item().then(
          () => 'resolved',
          () => 'rejected',
        ),
      )
    }
    return results
  }

  describe('when the client disconnects while the handler is working', () => {
    it.each([
      {
        name: 'approval, locked but with no client yet',
        operation: approve,
        pause: () => pauseAt(PartnerClientModel as never, 'beforeCreate'),
        before: PENDING,
        after: APPROVED,
      },
      {
        name: 'approval, between the client and the decision',
        operation: approve,
        pause: () => pauseAt(PartnerClientModel as never, 'afterCreate'),
        before: PENDING,
        after: APPROVED,
      },
      {
        name: 'approval, with every write done',
        operation: approve,
        pause: () =>
          pauseAt(PartnerClientApplicationModel as never, 'afterUpdate'),
        before: PENDING,
        after: APPROVED,
      },
      {
        name: 'submission',
        operation: submit,
        pause: () =>
          pauseAt(PartnerClientApplicationModel as never, 'beforeCreate'),
        prepare: withoutApplication,
        before: EMPTY,
        after: { ...EMPTY, status: 'PENDING' },
      },
      {
        name: 'direct creation',
        operation: createDirectly,
        pause: () => pauseAt(PartnerClientModel as never, 'beforeCreate'),
        prepare: withoutApplication,
        before: EMPTY,
        after: { ...EMPTY, clients: 1 },
      },
    ])(
      'leaves nothing behind and can be retried: $name',
      async ({ operation, pause, prepare, before, after }) => {
        await prepare?.()
        const paused = pause()
        const sent = send(operation)
        await sent.reaches(paused.reached)
        const pid = lastPid()

        sent.disconnect()
        await until(() => released(pid))
        expect(await state()).toEqual(before)

        paused.resume()
        const { error } = await sent.settled
        expect(await state()).toEqual(before)
        expect(error).toBeInstanceOf(Error)
        expect(commitEffect).not.toHaveBeenCalled()

        const retry = send(operation)
        expect(await retry.answered).toBe(201)
        await anotherRequest()
        expect(await state()).toEqual(after)
      },
      20_000,
    )

    it('rolls back once when the handler has returned but the response has not finished', async () => {
      const from = proxy.statements.length
      const written = deferred()
      const closed = deferred()
      let response!: Response
      const sent = send(async (res) => {
        response = res
        res.on('close', () => closed.resolve())
        await approve()
        res.write('partial')
        written.resolve()
        await closed.promise
      })
      await sent.reaches(written.promise)

      sent.disconnect()
      await closed.promise
      response.end()
      response.emit('finish')
      response.emit('close')
      await sent.settled
      await anotherRequest()

      expect(await state()).toEqual(PENDING)
      expect(commitEffect).not.toHaveBeenCalled()
      expect(
        statementsFrom(from).filter(({ sql }) => /^ROLLBACK;/.test(sql)),
      ).toHaveLength(1)
    })

    it('never runs a handler whose client left while waiting for a connection', async () => {
      const holder = await sequelize.transaction()
      const release = () => holder.rollback().catch(() => undefined)
      cleanups.push(release)
      const sent = send(() => undefined)
      await requestQueued()

      sent.disconnect()
      await sent.closed
      const from = proxy.statements.length
      await release()
      // The holder's ROLLBACK, then the request's own transaction, ended
      // without its handler.
      const commands = () =>
        statementsFrom(from).map(({ sql }) => sql.split(/[ ;]/)[0])
      await until(() => sent.calls() || commands().length === 3)
      expect(sent.calls()).toBe(0)
      expect(commands()).toEqual(['ROLLBACK', 'START', 'ROLLBACK'])

      await anotherRequest()
      expect(sent.calls()).toBe(0)
      expect(commitEffect).not.toHaveBeenCalled()
    })

    it('rolls back on the same session when SQL in flight can still finish', async () => {
      await blocker.query('BEGIN; LOCK TABLE doe_partner_client IN SHARE MODE')
      const sent = send(approve)
      await sent.started
      await until(async () => (await backend(lastPid()))?.waiting)
      const pid = lastPid()

      sent.disconnect()
      await sleep(200)
      await blocker.query('COMMIT')
      await until(() => released(pid))
      await sent.settled

      expect(await state()).toEqual(PENDING)
      expect(await anotherRequest()).toBe(pid)
    })
  })

  describe('work that outlives its rolled-back request', () => {
    /** A handler stopped inside a savepoint, with its transaction rolled back. */
    const abandoned = async (late: (savepoint: Transaction) => unknown) => {
      const reached = deferred()
      const resume = deferred()
      cleanups.push(resume.resolve)
      const sent = send(async () => {
        const root = currentTransaction()
        await sequelize.transaction(
          { transaction: root },
          async (savepoint) => {
            await sequelize.query(
              `SELECT pg_advisory_xact_lock(7), id FROM doe_partner_client_application FOR UPDATE`,
              { transaction: savepoint },
            )
            reached.resolve()
            await resume.promise
            await late(savepoint)
          },
        )
      })
      await sent.reaches(reached.promise)
      const pid = lastPid()
      const closedAt = Date.now()
      sent.disconnect()
      return { pid, closedAt, resume: resume.resolve, settled: sent.settled }
    }

    it('recovers the locks and the pool while the handler is still stalled', async () => {
      const { pid, closedAt, resume, settled } = await abandoned(approve)

      await until(async () => {
        const [{ free }] = await rows<{ free: boolean }>(
          'SELECT pg_try_advisory_lock(7) AS free',
        )
        return free
      })
      await observer.query('SELECT pg_advisory_unlock_all()')
      await observer.query(
        'BEGIN; SELECT id FROM doe_partner_client_application FOR UPDATE NOWAIT; COMMIT',
      )
      expect(await anotherRequest()).toBe(pid)
      expect(Date.now() - closedAt).toBeLessThan(CLEANUP_DEADLINE_MS)

      await sleep(CLEANUP_DEADLINE_MS - (Date.now() - closedAt))
      resume()
      expect((await settled).error).toBeInstanceOf(Error)
      expect(await state()).toEqual(PENDING)
      expect(commitEffect).not.toHaveBeenCalled()
    }, 20_000)

    it.each(['commit', 'rollback'] as const)(
      'sends nothing to a borrower of the same session, which can still %s',
      async (end) => {
        let results: Array<string> = []
        const { pid, resume, settled } = await abandoned(async (savepoint) => {
          const root = (savepoint as unknown as { parent: Transaction }).parent
          const write = "INSERT INTO marker VALUES ('abandoned')"
          results = await outcomes([
            () => sequelize.query('SELECT 1', { transaction: savepoint }),
            () => sequelize.query(write, { transaction: savepoint }),
            () => sequelize.query('SELECT 1', { transaction: root }),
            () => sequelize.query(write, { transaction: root }),
            () => sequelize.query('SELECT 1'),
            () => sequelize.query(write),
            () =>
              sequelize.transaction({ transaction: savepoint }, (nested) =>
                sequelize.query(write, { transaction: nested }),
              ),
            () =>
              sequelize.transaction({ transaction: root }, (nested) =>
                sequelize.query(write, { transaction: nested }),
              ),
          ])
          throw new Error('late failure, which triggers savepoint cleanup')
        })
        await until(() => released(pid))

        const { borrower, pid: borrowedPid } = await borrow()
        expect(borrowedPid).toBe(pid)
        const from = proxy.statements.length

        resume()
        await settled
        expect(statementsFrom(from)).toEqual([])
        expect(results).toEqual(Array(8).fill('rejected'))

        const [seen] = await sequelize.query('SELECT owner FROM marker', {
          transaction: borrower,
        })
        expect(seen).toEqual([{ owner: 'borrower' }])
        await borrower[end]()
        expect(await state()).toEqual({
          ...PENDING,
          markers: end === 'commit' ? 'borrower' : '',
        })
      },
    )

    /**
     * Holds the next matching query inside an awaited `beforeQuery` hook, after
     * every check made up to that point has passed.
     */
    const stallInHook = (
      matches: (options: {
        completesTransaction?: boolean
        transaction?: { name?: string }
        type?: string
      }) => boolean,
    ) => {
      const reached = deferred()
      const resume = deferred()
      const remove = () => sequelize.removeHook('beforeQuery', 'stall')
      sequelize.addHook('beforeQuery', 'stall', async (options) => {
        if (!matches(options as never)) return
        remove()
        reached.resolve()
        await resume.promise
      })
      cleanups.push(remove, resume.resolve)
      return { reached: reached.promise, resume: resume.resolve }
    }

    it.each([
      {
        name: 'a write',
        stall: () => stallInHook(({ type }) => type === 'INSERT'),
        work: (savepoint: Transaction) =>
          sequelize.query("INSERT INTO marker VALUES ('abandoned')", {
            transaction: savepoint,
            type: 'INSERT' as never,
          }),
      },
      {
        name: 'a savepoint cleanup',
        stall: () =>
          stallInHook(
            ({ completesTransaction, transaction }) =>
              !!completesTransaction && !!transaction?.name,
          ),
        work: () => {
          throw new Error('rolls back the savepoint')
        },
      },
    ])(
      'does not send $name already past its checks when the request ends',
      async ({ stall, work }) => {
        for (const outcome of ['rollback', 'commit'] as const) {
          // Registered after the first request, so after any hook the
          // middleware installs.
          await anotherRequest()
          await observer.query('TRUNCATE marker')
          const stalled = stall()
          const late = deferred()
          const sent = send(async () => {
            const unfinished = sequelize
              .transaction({ transaction: currentTransaction() }, async (t) =>
                work(t),
              )
              .catch(() => undefined)
              .then(() => late.resolve())
            await (outcome === 'commit' ? stalled.reached : unfinished)
          })
          await sent.reaches(stalled.reached)
          const pid = lastPid()

          if (outcome === 'rollback') sent.disconnect()
          await sent.closed
          await until(() => released(pid))
          const { borrower, pid: borrowedPid } = await borrow()
          expect(borrowedPid).toBe(pid)
          const from = proxy.statements.length

          stalled.resume()
          await late.promise
          expect(statementsFrom(from)).toEqual([])
          expect(commitEffect).toHaveBeenCalledTimes(
            outcome === 'commit' ? 1 : 0,
          )

          await borrower.commit()
          expect(await state()).toEqual({ ...PENDING, markers: 'borrower' })
        }
      },
    )
  })

  describe('a new connection without the client check', () => {
    it.each([
      { name: 'the server refuses it', sql: 'SET no_such_setting = 1' },
      {
        name: 'the session dies during it',
        sql: 'SELECT pg_terminate_backend(pg_backend_pid())',
      },
    ])('is closed before a request can use it: $name', async ({ sql }) => {
      const healthy = await anotherRequest()
      await until(() => released(healthy))
      await pool().destroyAllNow()
      await until(async () => !(await appSessions()).length)
      sabotage = sql

      const sent = send(approve)
      expect(await sent.answered).toBe(500)
      const refused = lastPid()

      expect(sent.calls()).toBe(0)
      await until(async () => !(await appSessions()).length)

      const replacement = await anotherRequest()
      expect(replacement).not.toBe(refused)
      expect(await appSessions()).toEqual([replacement])
      const [setting] = await sequelize.query(
        'SHOW client_connection_check_interval',
        { transaction: null },
      )
      expect(setting).toEqual({ client_connection_check_interval: '1s' })
      expect(await state()).toEqual(PENDING)
    })
  })

  describe('when SQL in flight cannot finish before the deadline', () => {
    /** An approval whose client INSERT waits on a lock nobody releases. */
    const blockedApproval = async () => {
      await blocker.query('BEGIN; LOCK TABLE doe_partner_client IN SHARE MODE')
      const sent = send(approve)
      await sent.started
      await until(async () => (await backend(lastPid()))?.waiting)
      const pid = lastPid()
      const closedAt = Date.now()
      sent.disconnect()
      return { pid, closedAt, settled: sent.settled }
    }

    /** Both locks the approval held, taken while its blocker is in place. */
    const expectRecovered = async (pid: number, closedAt: number) => {
      await until(async () => !(await backend(pid)))
      await observer.query(
        'SELECT id FROM doe_partner_client_application FOR UPDATE NOWAIT',
      )
      const [{ free }] = await rows<{ free: boolean }>(
        `SELECT pg_try_advisory_xact_lock(hashtext('doe_partner_client:${NATIONAL_ID}')) AS free`,
      )
      expect(free).toBe(true)
      expect(Date.now() - closedAt).toBeLessThan(CLEANUP_DEADLINE_MS)
    }

    it.each(['commit', 'rollback'] as const)(
      'ends the session, frees its locks and replaces it for a borrower, which can %s',
      async (end) => {
        const { pid, closedAt, settled } = await blockedApproval()

        await expectRecovered(pid, closedAt)
        const { borrower, pid: replacement } = await borrow()
        expect(replacement).not.toBe(pid)
        expect(Date.now() - closedAt).toBeLessThan(CLEANUP_DEADLINE_MS)

        expect((await settled).error).toBeInstanceOf(Error)
        await blocker.query('ROLLBACK')
        await borrower[end]()
        expect(await state()).toEqual({
          ...PENDING,
          markers: end === 'commit' ? 'borrower' : '',
        })
      },
      20_000,
    )

    it('gives the pool slot to a request already waiting, undisturbed by the old session ending', async () => {
      const { pid, closedAt } = await blockedApproval()
      const waiting = send(() => sequelize.query('SELECT pg_sleep(2.5)'))

      await waiting.started
      expect(Date.now() - closedAt).toBeLessThan(CLEANUP_DEADLINE_MS)
      await expectRecovered(pid, closedAt)

      expect(await waiting.answered).toBe(201)
      expect(lastPid()).not.toBe(pid)
    }, 20_000)

    it('lets a connected client wait longer than the deadline', async () => {
      await blocker.query('BEGIN; LOCK TABLE doe_partner_client IN SHARE MODE')
      const sent = send(approve)
      await sent.started
      await until(async () => (await backend(lastPid()))?.waiting)

      await sleep(CLEANUP_DEADLINE_MS + 1_000)
      await blocker.query('COMMIT')

      expect(await sent.answered).toBe(201)
      await until(() => commitEffect.mock.calls.length)
      expect(await state()).toEqual(APPROVED)
    }, 20_000)
  })
})
