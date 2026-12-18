import { createCache } from 'cache-manager'
import type { Transaction } from 'sequelize'
import { Sequelize } from 'sequelize-typescript'

import { CACHE_MANAGER } from '@nestjs/cache-manager'
import type { INestApplication } from '@nestjs/common'
import { SchedulerRegistry } from '@nestjs/schedule'
import { Test } from '@nestjs/testing'

import { DMRSequelizeConfigService } from '@dmr.is/db'
import {
  currentTransaction,
  deferred,
  itEndsRequestTransactions,
  PostgresProxy,
  ProbeController,
  sendProbe,
  until,
} from '@dmr.is/shared-middleware/testing'

import { StatusIdEnum } from '../models/status.model'
import { PdfService } from '../modules/advert/pdf/pdf.service'
import { GetPublicationsDto } from '../modules/advert/publications/dto/publication.dto'
import { IPublicationService } from '../modules/advert/publications/publication.service.interface'
import { IAdvertPublishService } from '../modules/advert/publish/advert-publish.service.interface'
import { IPublishingTaskService } from '../modules/advert/tasks/publishing/publishing.task.interface'
import { AppModule } from './app.module'

const ID = '11111111-1111-4111-8111-111111111111'

describe('request transaction on PostgreSQL', () => {
  let app: INestApplication
  let proxy: PostgresProxy
  // Publishing evicts cached adverts, and `test-env.ts` selects a Redis that
  // does not exist.
  const cache = createCache()

  beforeAll(async () => {
    proxy = await PostgresProxy.start({
      host: process.env.DB_HOST as string,
      port: Number(process.env.DB_PORT),
    })
    const createOptions =
      DMRSequelizeConfigService.prototype.createSequelizeOptions
    jest
      .spyOn(DMRSequelizeConfigService.prototype, 'createSequelizeOptions')
      .mockImplementation(function (this: DMRSequelizeConfigService) {
        return { ...createOptions.call(this), port: proxy.port }
      })

    const module = await Test.createTestingModule({
      imports: [AppModule],
      controllers: [ProbeController],
    })
      .overrideProvider(CACHE_MANAGER)
      .useValue(cache)
      .compile()
    app = module.createNestApplication()
    await app.listen(0, '127.0.0.1')
    app
      .get(SchedulerRegistry)
      .getCronJobs()
      .forEach((job) => job.stop())
  }, 60_000)

  afterAll(async () => {
    await app?.close()
    await proxy?.stop()
  })

  itEndsRequestTransactions(() => app)

  /** One advert with one publication, ready to be published today. */
  const seedAdvert = async () => {
    await app.get(Sequelize).query(`
      TRUNCATE advert_type, advert_category, advert_status CASCADE;
      INSERT INTO advert_type (id, title, slug) VALUES ('${ID}', 'Type', 'type');
      INSERT INTO advert_category (id, title, slug) VALUES ('${ID}', 'Category', 'category');
      INSERT INTO advert_status (id, title, slug) VALUES
        ('${StatusIdEnum.READY_FOR_PUBLICATION}', 'Ready', 'ready'),
        ('${StatusIdEnum.IN_PUBLISHING}', 'In publishing', 'in-publishing'),
        ('${StatusIdEnum.PUBLISHED}', 'Published', 'published');
      INSERT INTO advert (id, advert_type_id, advert_category_id, advert_status_id, title, created_by)
        VALUES ('${ID}', '${ID}', '${ID}', '${StatusIdEnum.READY_FOR_PUBLICATION}', 'Advert', 'Test');
      -- Version B: only the first version is charged for.
      INSERT INTO advert_publication (id, advert_id, scheduled_at, version_number)
        VALUES ('${ID}', '${ID}', now(), 2);
    `)
  }

  /**
   * Publishing starts the PDF and does not wait for it, so its `pdf_url` write
   * usually comes after the request, or the task's transaction, has ended.
   */
  describe('the PDF of a published advert', () => {
    type Attempt = { started: Promise<void>; finish: () => void }

    /** The listener's first attempt at the PDF, and its first retry. */
    let pdf: Attempt
    let retry: Attempt

    /** What a failed test may still hold, which would stall `app.close()`. */
    let cleanups: Array<() => unknown>

    afterEach(async () => {
      for (const cleanup of cleanups) await cleanup()
    })

    const publication = async () => {
      const row = await app
        .get(Sequelize)
        .query(
          'SELECT published_at IS NOT NULL AS published, pdf_url AS url FROM advert_publication',
          { plain: true, transaction: null },
        )
      return row as { published: boolean; url: string | null }
    }

    const publish = () =>
      app
        .get<IAdvertPublishService>(IAdvertPublishService, { strict: false })
        .publishNextPublications([ID])

    const publishScheduled = () =>
      app
        .get<IPublishingTaskService>(IPublishingTaskService, { strict: false })
        .publishAdverts()

    beforeEach(async () => {
      await seedAdvert()

      const attempts = [0, 1].map(() => ({
        started: deferred(),
        finished: deferred(),
      }))
      ;[pdf, retry] = attempts.map(({ started, finished }) => ({
        started: started.promise,
        finish: finished.resolve,
      }))
      cleanups = [pdf.finish, retry.finish]
      let calls = 0
      jest
        .spyOn(PdfService.prototype, 'generatePdfFromHtml')
        .mockImplementation(async () => {
          const attempt = attempts[calls++]
          attempt.started.resolve()
          await attempt.finished.promise
          return Buffer.from('pdf')
        })
      jest
        .spyOn(PdfService.prototype, 'uploadPdfToS3')
        .mockResolvedValue({ s3Url: 'https://example.test/advert.pdf' })
    })

    const expectSaved = async () => {
      await until(async () => (await publication()).url)
      expect(await publication()).toEqual({
        published: true,
        url: 'https://example.test/advert.pdf',
      })
    }

    it('is saved when it finishes after the publish request has committed', async () => {
      const effect = jest.fn()
      const sent = sendProbe(app, publish, effect)
      expect(await sent.answered).toBe(201)
      await pdf.started
      await until(() => effect.mock.calls.length)
      expect(await publication()).toEqual({ published: true, url: null })

      pdf.finish()

      await expectSaved()
    })

    it('is saved when the client disconnects after the publish has committed', async () => {
      const resume = deferred()
      cleanups.push(resume.resolve)
      const sent = sendProbe(
        app,
        async () => {
          await publish()
          await resume.promise
        },
        jest.fn(),
      )
      await sent.reaches(pdf.started)

      sent.disconnect()
      await sent.closed
      resume.resolve()
      await sent.settled
      pdf.finish()

      await expectSaved()
    })

    it('is saved when it finishes after the scheduled publish has committed', async () => {
      await publishScheduled()
      await pdf.started
      expect(await publication()).toEqual({ published: true, url: null })

      pdf.finish()

      await expectSaved()
    })

    it('is refused while the scheduled publish is committing, then saved by the retry', async () => {
      const from = proxy.statements.length
      const commit = proxy.hold(/^COMMIT/)
      const published = publishScheduled()
      cleanups.push(commit.release, () => published)
      await commit.reached

      // The first attempt ends with COMMIT on the wire. The second starts only
      // because the first one failed to save.
      pdf.finish()
      await retry.started
      expect(await publication()).toEqual({ published: false, url: null })
      const written = proxy.statements
        .slice(from)
        .filter(({ sql }) => /^UPDATE.*pdf_url/i.test(sql))
      expect(written).toEqual([])

      commit.release()
      await published
      expect(await publication()).toEqual({ published: true, url: null })
      retry.finish()

      await expectSaved()
    })
  })

  /**
   * A hit close to expiry answers from the cache and refreshes the entry from a
   * timer, which the request can end before, during or after.
   */
  describe('the cached list of published adverts', () => {
    const MINUTE = 60_000

    let key: string
    let cleanups: Array<() => unknown>

    const getPublications = async () => {
      // Request-scoped, so not available through `get`.
      const service = await app.resolve<IPublicationService>(
        IPublicationService,
        undefined,
        { strict: false },
      )
      return service.getPublications({ page: 1, pageSize: 10 })
    }

    const titles = ({ publications }: GetPublicationsDto) =>
      publications.map(({ title }) => title)

    const entry = async () => {
      const cached = await cache.get<{ data: GetPublicationsDto; exp: number }>(
        key,
      )
      return {
        titles: cached && titles(cached.data),
        minutesLeft: Math.round(((cached?.exp ?? 0) - Date.now()) / MINUTE),
      }
    }

    const setTitle = (title: string, transaction: Transaction | null) =>
      app
        .get(Sequelize)
        .query(`UPDATE advert SET title = '${title}'`, { transaction })

    /** A request that renames the advert and then reads the list. */
    const renameAndRead = (hold?: Promise<void>) => {
      const committed = deferred()
      const read = deferred<Array<string>>()
      const from = proxy.statements.length
      const sent = sendProbe(
        app,
        async () => {
          await setTitle('renamed by the request', currentTransaction())
          read.resolve(titles(await getPublications()))
          await hold
        },
        committed.resolve,
      )
      /** Sessions that read publications, and the request's own. */
      const sessions = () => {
        const sentSince = proxy.statements.slice(from)
        const pids = (pattern: RegExp) => [
          ...new Set(
            sentSince.filter(({ sql }) => pattern.test(sql)).map((s) => s.pid),
          ),
        ]
        return {
          request: pids(/^UPDATE advert SET title/)[0],
          readers: pids(/^SELECT.*"advert_publication"/s),
        }
      }
      return {
        ...sent,
        read: read.promise,
        committed: committed.promise,
        sessions,
      }
    }

    /** Holds the refresh timer, which stays in the request's CLS context. */
    const holdRefresh = () => {
      const scheduled = deferred()
      const gate = deferred()
      const original = global.setTimeout
      const spy = jest.spyOn(global, 'setTimeout').mockImplementation(((
        callback: () => void,
        ...rest: Array<never>
      ) => {
        if (!/cache\.decorator/.test(new Error().stack ?? '')) {
          return original(callback, ...rest)
        }
        return original(
          async () => {
            scheduled.resolve()
            await gate.promise
            callback()
          },
          ...rest,
        )
      }) as never)
      cleanups.push(gate.resolve, () => spy.mockRestore())
      return { scheduled: scheduled.promise, run: gate.resolve }
    }

    beforeEach(async () => {
      cleanups = []
      await cache.clear()
      await seedAdvert()
      await app.get(Sequelize).query(`
        UPDATE advert SET title = 'cached', publication_number = '20260101001';
        UPDATE advert_publication SET published_at = now();
      `)

      const set = jest.spyOn(cache, 'set')
      await getPublications()
      key = set.mock.calls
        .map(([name]) => name)
        .find((name) => name.startsWith('getPublications:')) as string
      set.mockRestore()
      expect(await entry()).toEqual({ titles: ['cached'], minutesLeft: 5 })

      // Half a minute left: within the minute in which a hit refreshes.
      const cached = await cache.get<{ data: GetPublicationsDto }>(key)
      const left = MINUTE / 2
      await cache.set(key, { ...cached, exp: Date.now() + left }, left)
      await setTitle('committed earlier', null)
    })

    afterEach(async () => {
      for (const cleanup of cleanups) await cleanup()
    })

    const expectRefreshed = async (title: string) => {
      await until(async () => (await entry()).minutesLeft > 1)
      expect(await entry()).toEqual({ titles: [title], minutesLeft: 5 })
    }

    it('is refreshed outside a request that is still running', async () => {
      const finish = deferred()
      cleanups.push(finish.resolve)
      const refresh = holdRefresh()
      const sent = renameAndRead(finish.promise)
      expect(await sent.read).toEqual(['cached'])
      await refresh.scheduled

      refresh.run()

      // Not the request's title, which could still be rolled back.
      await expectRefreshed('committed earlier')
      const { request, readers } = sent.sessions()
      expect(readers).not.toEqual([])
      expect(readers).not.toContain(request)

      finish.resolve()
      expect(await sent.answered).toBe(201)
      await sent.committed
    }, 10_000)

    it('is refreshed while the request is committing', async () => {
      const commit = proxy.hold(/^COMMIT/)
      cleanups.push(commit.release)
      const refresh = holdRefresh()
      const sent = renameAndRead()
      expect(await sent.read).toEqual(['cached'])
      expect(await sent.answered).toBe(201)
      await commit.reached
      await refresh.scheduled
      expect((await entry()).titles).toEqual(['cached'])

      refresh.run()

      await expectRefreshed('committed earlier')
      const { request, readers } = sent.sessions()
      expect(readers).not.toEqual([])
      expect(readers).not.toContain(request)

      commit.release()
      await sent.committed
    }, 10_000)

    it('is refreshed after the request has committed', async () => {
      const refresh = holdRefresh()
      const sent = renameAndRead()
      expect(await sent.read).toEqual(['cached'])
      expect(await sent.answered).toBe(201)
      await sent.committed
      await refresh.scheduled

      refresh.run()

      await expectRefreshed('renamed by the request')
    }, 10_000)

    it('is read in the request transaction when it is not cached', async () => {
      await cache.clear()
      const sent = renameAndRead()

      expect(await sent.read).toEqual(['renamed by the request'])
      expect(await sent.answered).toBe(201)
      const { request, readers } = sent.sessions()
      expect(readers).toEqual([request])
      expect(await entry()).toEqual({
        titles: ['renamed by the request'],
        minutesLeft: 5,
      })
    })
  })
})
