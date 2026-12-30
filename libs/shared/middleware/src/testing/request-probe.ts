import { getNamespace } from 'cls-hooked'
import type { Response } from 'express'
import { randomUUID } from 'node:crypto'
import { type IncomingMessage, request, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { setTimeout as sleep } from 'node:timers/promises'
import type { Transaction } from 'sequelize'
import { Sequelize } from 'sequelize-typescript'

import {
  Controller,
  Headers,
  type INestApplication,
  InternalServerErrorException,
  Post,
  Res,
  VERSION_NEUTRAL,
} from '@nestjs/common'

import { CLS_NAMESPACE } from '@dmr.is/constants'

export type Handler = (res: Response) => unknown

const PROBE_ID = 'x-probe-id'

/**
 * A route that runs the handler of the probe it is sent by, behind everything
 * the real `AppModule` mounts.
 */
@Controller({ path: 'probe', version: VERSION_NEUTRAL })
export class ProbeController {
  static readonly handlers = new Map<string, Handler>()

  @Post()
  run(
    @Headers(PROBE_ID) id: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    return ProbeController.handlers.get(id)?.(res)
  }
}

export const deferred = <T = void>() => {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((r) => (resolve = r))
  return { promise, resolve }
}

export const until = async (condition: () => unknown) => {
  const deadline = Date.now() + 5_000
  while (!(await condition())) {
    if (Date.now() > deadline) throw new Error(`Timed out: ${condition}`)
    await sleep(10)
  }
}

export const currentTransaction = (): Transaction =>
  getNamespace(CLS_NAMESPACE)?.get('transaction')

/**
 * Sends a request handled by `work`. `effect` is registered to run when the
 * request's own transaction commits; `settled` follows the handler, which can
 * outlive the request. `closed` is the server's view of the connection, and
 * also comes when the handler never runs.
 */
export const sendProbe = (
  app: INestApplication,
  work: Handler,
  effect: () => void,
) => {
  const settled = deferred<{ error?: Error }>()
  const started = deferred()
  const answered = deferred<number | 'disconnected'>()
  const closed = deferred()
  const id = randomUUID()
  let calls = 0

  ProbeController.handlers.set(id, async (res) => {
    calls += 1
    currentTransaction().afterCommit(() => effect())
    started.resolve()
    try {
      await work(res)
      settled.resolve({})
    } catch (error) {
      settled.resolve({ error: error as Error })
      throw error
    }
  })

  const server = app.getHttpServer()
  const watchClose = (incoming: IncomingMessage, res: ServerResponse) => {
    if (incoming.headers[PROBE_ID] !== id) return
    server.off('request', watchClose)
    // Every `close` listener runs before what awaits this, the middleware's
    // included, so the outcome is decided by then.
    res.on('close', () => closed.resolve())
  }
  server.on('request', watchClose)

  const { port } = server.address() as AddressInfo
  const req = request(
    {
      host: '127.0.0.1',
      port,
      path: '/probe',
      method: 'POST',
      agent: false,
      headers: { [PROBE_ID]: id },
    },
    (res) => {
      res.on('error', () => answered.resolve('disconnected'))
      res.on('end', () => answered.resolve(res.statusCode ?? 0))
      res.resume()
    },
  )
  req.on('error', () => answered.resolve('disconnected'))
  req.end()

  return {
    started: started.promise,
    settled: settled.promise,
    answered: answered.promise,
    closed: closed.promise,
    calls: () => calls,
    disconnect: () => req.destroy(),
    /** Waits for `point`, failing at once if the handler ends before it. */
    reaches: (point: Promise<void>) =>
      Promise.race([
        point,
        settled.promise.then(({ error }) => {
          throw error ?? new Error('The handler ended before this point')
        }),
      ]),
  }
}

/**
 * One commit, one error and one disconnect through an app's own middleware
 * configuration. The full matrix is in the Directorate of Equality API's
 * `request-transaction.integration.spec.ts`.
 */
export const itEndsRequestTransactions = (getApp: () => INestApplication) => {
  const insert = (transaction: Transaction) =>
    getApp()
      .get(Sequelize)
      .query("INSERT INTO marker VALUES ('request')", { transaction })

  const committedRows = async () => {
    const [rows] = await getApp()
      .get(Sequelize)
      .query('SELECT owner FROM marker', { transaction: null })
    return rows.length
  }

  const inSavepoint = (work: (savepoint: Transaction) => Promise<unknown>) =>
    getApp()
      .get(Sequelize)
      .transaction({ transaction: currentTransaction() }, work)

  /** Every connection is back: the pool can serve all of them at once. */
  const expectPoolAvailable = async () => {
    const sequelize = getApp().get(Sequelize)
    const all = await Promise.all(
      Array.from({ length: 5 }, () => sequelize.transaction()),
    )
    await Promise.all(all.map((transaction) => transaction.rollback()))
  }

  beforeEach(async () => {
    const sequelize = getApp().get(Sequelize)
    await sequelize.query('CREATE TABLE IF NOT EXISTS marker (owner text)')
    await sequelize.query('TRUNCATE marker')
  })

  it('commits a successful request and runs its commit effect once', async () => {
    const effect = jest.fn()
    const sent = sendProbe(getApp(), () => inSavepoint(insert), effect)

    expect(await sent.answered).toBe(201)
    await until(() => effect.mock.calls.length)

    expect(await committedRows()).toBe(1)
    await expectPoolAvailable()
    expect(effect).toHaveBeenCalledTimes(1)
  })

  it('rolls back a failed request', async () => {
    const effect = jest.fn()
    const sent = sendProbe(
      getApp(),
      async () => {
        await inSavepoint(insert)
        throw new InternalServerErrorException()
      },
      effect,
    )

    expect(await sent.answered).toBe(500)
    await expectPoolAvailable()

    expect(await committedRows()).toBe(0)
    expect(effect).not.toHaveBeenCalled()
  })

  it('rolls back a request whose client disconnects, and all its later work', async () => {
    const effect = jest.fn()
    const reached = deferred()
    const resume = deferred()
    const sent = sendProbe(
      getApp(),
      () =>
        inSavepoint(async (savepoint) => {
          await insert(savepoint)
          reached.resolve()
          await resume.promise
          await insert(savepoint)
        }),
      effect,
    )
    await sent.reaches(reached.promise)

    sent.disconnect()
    await sent.closed
    await expectPoolAvailable()
    resume.resolve()

    expect((await sent.settled).error).toBeInstanceOf(Error)
    expect(await committedRows()).toBe(0)
    expect(effect).not.toHaveBeenCalled()
    await expectPoolAvailable()
  })
}
