import { Test } from '@nestjs/testing'

import { LOGGER_PROVIDER, LoggingModule } from '@dmr.is/logging'
import { ResultWrapper } from '@dmr.is/types'

import { JournalService } from './journal.service'
import { IJournalService } from './journal.service.interface'
import { MockJournalService } from './journal.service.mock'
describe('JournalService', () => {
  let service: IJournalService
  beforeAll(async () => {
    const app = await Test.createTestingModule({
      imports: [LoggingModule],
      providers: [
        {
          provide: IJournalService,
          useClass: MockJournalService,
        },
        {
          provide: LOGGER_PROVIDER,
          useValue: {
            info: jest.fn(),
            warn: jest.fn(),
            error: jest.fn(),
          },
        },
      ],
    }).compile()
    service = app.get<IJournalService>(IJournalService)
  })
  describe('getAdverts', () => {
    it('should return two mock adverts', async () => {
      const results = ResultWrapper.unwrap(await service.getAdverts())
      expect(results.adverts.length).toEqual(2)
    })
  })
})

describe('JournalService stored adverts', () => {
  const ADVERT_ID = 'advert-1'
  const date = new Date('2026-03-02T00:00:00.000Z')
  const storedAdvert = {
    id: ADVERT_ID,
    subject: 'um gjaldskrá',
    status: { id: 'status-1', title: 'Útgefin' },
    involvedParty: { id: 'party-1', title: 'Ráðuneytið', slug: 'raduneytid' },
    attachments: [],
    created: date,
    updated: date,
    signatureDate: date,
    publicationDate: date,
    documentHtml: '<p>Texti</p>',
    isLegacy: false,
  }
  const advertModel = {
    create: jest.fn(),
    update: jest.fn(),
    findByPk: jest.fn(),
    scope: () => advertModel,
  }
  const logger = {
    log: jest.fn(),
    info: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  }
  const sequelize = { transaction: jest.fn() }
  const cache = { stores: [], get: jest.fn(), set: jest.fn(), del: jest.fn() }
  const service = new (JournalService as unknown as new (
    ...args: Array<unknown>
  ) => JournalService)(
    logger,
    cache,
    advertModel,
    {},
    {},
    {},
    {},
    { bulkCreate: jest.fn() },
    {},
    {},
    {},
    {},
    { findOne: jest.fn().mockResolvedValue({ id: 'status-1' }) },
    {},
    sequelize,
  )

  beforeEach(() => {
    advertModel.create.mockResolvedValue({ id: ADVERT_ID })
    advertModel.findByPk.mockResolvedValue(storedAdvert)
  })

  const BODY =
    '<h3 class="article__title">1. gr.</h3>' +
    '<table width="520" border="1"><tbody><tr><td colspan="2">1</td></tr></tbody></table>'
  const SIGNATURE =
    '<div class="signature" style="margin-bottom: 1.5em;"><p align="center"><em>Ráðuneytið</em></p>' +
    '<div class="signature__content" style="display: grid; grid-template-columns: 1fr 1fr;">' +
    '<div class="signature__member"><p align="center" style="margin-bottom: 0"><strong>Jón</strong></p></div>' +
    '</div></div>'
  const PUBLICATION =
    '<p align="center" style="margin-top: 1.5em;">VIÐAUKI<br />(sjá PDF-skjal)</p>' +
    '<p align="center" style="margin-top: 1.5em;"><strong>B deild — Útgáfudagur: 2. mars 2026</strong></p>'
  const ADVERT_HTML = BODY + SIGNATURE + PUBLICATION
  const WITH_COMMENT = `<!-- drög -->${ADVERT_HTML}`

  it('stores the text, signature and publication line of a new advert', async () => {
    await service.create({
      advertId: ADVERT_ID,
      content: WITH_COMMENT,
      categories: [],
      publicationDate: date.toISOString(),
    } as never)

    expect(advertModel.create).toHaveBeenCalledWith(
      expect.objectContaining({ documentHtml: ADVERT_HTML }),
      expect.anything(),
    )
  })

  it('stores the text, signature and publication line of a changed advert', async () => {
    await service.updateAdvert(ADVERT_ID, {
      documentHtml: WITH_COMMENT,
    } as never)

    expect(advertModel.update).toHaveBeenCalledWith(
      { documentHtml: ADVERT_HTML },
      expect.anything(),
    )
  })

  it('leaves the stored text alone when only other fields change', async () => {
    await service.updateAdvert(ADVERT_ID, { subject: 'um annað' } as never)

    expect(advertModel.update).toHaveBeenCalledWith(
      { subject: 'um annað' },
      expect.anything(),
    )
  })

  it('returns the text of a legacy advert when it cannot be rewritten', async () => {
    advertModel.findByPk.mockResolvedValue({
      ...storedAdvert,
      documentHtml: WITH_COMMENT,
      isLegacy: true,
    })
    advertModel.update.mockRejectedValueOnce(new Error('no database'))

    const { advert } = ResultWrapper.unwrap(await service.getAdvert(ADVERT_ID))

    const text = advert.document.html?.replace(/<[^>]*>/g, '')
    expect(text).toBe(ADVERT_HTML.replace(/<[^>]*>/g, ''))
  })

  describe('in a transaction', () => {
    const cacheEnabled = process.env.ENABLE_REDIS
    let afterCommit: Array<() => Promise<void>>
    const transaction = {
      afterCommit: (hook: () => Promise<void>) => {
        afterCommit.push(hook)
      },
    }
    const savepoint = { parent: transaction }
    const commit = async () => {
      for (const hook of afterCommit) await hook()
    }

    beforeEach(() => {
      process.env.ENABLE_REDIS = 'true'
      afterCommit = []
      cache.get.mockResolvedValue(undefined)
      cache.del.mockResolvedValue(true)
      sequelize.transaction.mockImplementation((_options, work) =>
        work(savepoint),
      )
      advertModel.update.mockResolvedValue([1])
    })

    afterEach(() => {
      if (cacheEnabled === undefined) delete process.env.ENABLE_REDIS
      else process.env.ENABLE_REDIS = cacheEnabled
    })

    it('writes the advert and reads it back in the given transaction', async () => {
      await service.updateAdvert(
        ADVERT_ID,
        { documentHtml: ADVERT_HTML } as never,
        transaction as never,
      )

      expect(advertModel.update).toHaveBeenCalledWith(
        { documentHtml: ADVERT_HTML },
        { where: { id: ADVERT_ID }, transaction },
      )
      expect(advertModel.findByPk).toHaveBeenCalledWith(
        ADVERT_ID,
        expect.objectContaining({ transaction }),
      )
    })

    it('rewrites a legacy advert in a savepoint of the given transaction', async () => {
      // Another connection would wait for the row this transaction has locked,
      // and an error outside a savepoint would fail the whole transaction.
      advertModel.findByPk.mockResolvedValue({
        ...storedAdvert,
        isLegacy: true,
      })

      await service.updateAdvert(
        ADVERT_ID,
        { documentHtml: ADVERT_HTML } as never,
        transaction as never,
      )

      expect(advertModel.update).toHaveBeenCalledTimes(2)
      expect(advertModel.update).toHaveBeenLastCalledWith(
        expect.objectContaining({ isLegacy: false }),
        { where: { id: ADVERT_ID }, transaction: savepoint },
      )
      expect(sequelize.transaction).toHaveBeenCalledWith(
        { transaction },
        expect.any(Function),
      )
    })

    it('clears the cached advert only after the commit', async () => {
      await service.updateAdvert(
        ADVERT_ID,
        { subject: 'um annað' } as never,
        transaction as never,
      )
      expect(cache.del).not.toHaveBeenCalled()

      await commit()
      expect(cache.del).toHaveBeenCalled()
    })

    it('logs when the cache cannot be cleared after the commit', async () => {
      cache.del.mockRejectedValue(new Error('redis down'))

      await service.updateAdvert(
        ADVERT_ID,
        { subject: 'um annað' } as never,
        transaction as never,
      )

      await expect(commit()).resolves.toBeUndefined()
      expect(logger.error).toHaveBeenCalledWith(
        'Failed to clear the cached advert',
        expect.objectContaining({ metadata: { advertId: ADVERT_ID } }),
      )
    })

    it('clears the cached advert at once without a transaction', async () => {
      await service.updateAdvert(ADVERT_ID, { subject: 'um annað' } as never)

      expect(cache.del).toHaveBeenCalled()
    })
  })
})

describe('JournalService lists', () => {
  const TOTAL = 250
  const date = new Date('2026-03-02T00:00:00.000Z')

  // Answers a query as the database would: the rows from `offset`, at most
  // `limit` of them.
  const listModel = (row: (index: number) => object) => ({
    findAndCountAll: jest.fn(
      async ({ limit, offset }: { limit: number; offset: number }) => ({
        rows: Array.from({ length: TOTAL }, (_, index) => row(index + 1)).slice(
          offset,
          offset + limit,
        ),
        count: TOTAL,
      }),
    ),
  })
  const advert = (index: number) => ({
    id: `advert-${index}`,
    subject: 'um gjaldskrá',
    status: { id: 'status-1', title: 'Útgefin' },
    involvedParty: { id: 'party-1', title: 'Ráðuneytið', slug: 'raduneytid' },
    attachments: [],
    created: date,
    updated: date,
    signatureDate: date,
    publicationDate: date,
    documentHtml: '<p>Texti</p>',
    isLegacy: false,
  })
  const titled = (index: number) => ({
    id: `id-${index}`,
    title: `Titill ${index}`,
    slug: `titill-${index}`,
  })
  const caseModel = { findOne: jest.fn() }
  const service = new (JournalService as unknown as new (
    ...args: Array<unknown>
  ) => JournalService)(
    { log: jest.fn(), info: jest.fn(), error: jest.fn(), debug: jest.fn() },
    { stores: [], get: jest.fn(), set: jest.fn(), del: jest.fn() },
    listModel(advert),
    listModel(titled),
    listModel(titled),
    listModel(titled),
    listModel(titled),
    {},
    {},
    {},
    {},
    caseModel,
  )

  // Query parameters of the advert list arrive as strings.
  const getAdverts = async (params?: Record<string, string>) =>
    ResultWrapper.unwrap(await service.getAdverts(params as never))

  describe('getAdverts', () => {
    it.each([
      { pageSize: undefined, rows: 20, totalPages: 13 },
      { pageSize: '100', rows: 100, totalPages: 3 },
      { pageSize: '101', rows: 100, totalPages: 3 },
      { pageSize: '0', rows: 1, totalPages: 250 },
      { pageSize: '1.5', rows: 1, totalPages: 250 },
    ])(
      'returns $rows adverts for page size $pageSize',
      async ({ pageSize, rows, totalPages }) => {
        const { adverts, paging } = await getAdverts(
          pageSize ? { pageSize } : undefined,
        )

        expect(adverts).toHaveLength(rows)
        expect(paging).toMatchObject({ page: 1, pageSize: rows, totalPages })
      },
    )

    it('starts page 2 at the advert after the last one on page 1', async () => {
      const { adverts, paging } = await getAdverts({
        page: '2',
        pageSize: '101',
      })

      expect(adverts[0].id).toBe('advert-101')
      expect(paging).toMatchObject({
        page: 2,
        pageSize: 100,
        previousPage: 1,
        nextPage: 3,
      })
    })

    it.each([
      { result: 'an advert', found: { advert: advert(1) }, rows: 1 },
      { result: 'no advert', found: null, rows: 0 },
    ])(
      'gives the same page size when a case number finds $result',
      async ({ found, rows }) => {
        caseModel.findOne.mockResolvedValue(found)

        const { adverts, paging } = await getAdverts({
          search: '20260300001',
          pageSize: '101',
        })

        expect(adverts).toHaveLength(rows)
        expect(paging.pageSize).toBe(100)
      },
    )
  })

  it('returns every category, department and institution on a page of 1000', async () => {
    const params = { page: 1, pageSize: 1000 }

    const { mainCategories } = ResultWrapper.unwrap(
      await service.getMainCategories(params),
    )
    const { categories } = ResultWrapper.unwrap(
      await service.getCategories(params),
    )
    const { departments } = ResultWrapper.unwrap(
      await service.getDepartments(params),
    )
    const { institutions } = ResultWrapper.unwrap(
      await service.getInstitutions(params),
    )

    expect(mainCategories).toHaveLength(TOTAL)
    expect(categories).toHaveLength(TOTAL)
    expect(departments).toHaveLength(TOTAL)
    expect(institutions).toHaveLength(TOTAL)
  })
})
