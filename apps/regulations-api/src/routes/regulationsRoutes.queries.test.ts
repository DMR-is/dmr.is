import Fastify, { FastifyInstance } from 'fastify'

import { createInMemoryRedis } from '../utils/inMemoryRedis.testing'

const query = jest.fn()
const count = jest.fn()
const findAll = jest.fn()

jest.mock('../models', () => ({
  DB_Regulation: {
    count: () => count(),
    findAll: (...args: Array<unknown>) => findAll(...args),
  },
  DB_Ministry: { findOne: async () => ({ slug: 'irn', name: 'Innviðir' }) },
}))
jest.mock('../utils/sequelize', () => ({
  db: { query: (...args: Array<unknown>) => query(...args) },
}))

import { regulationsRoutes } from './regulationsRoutes'

// Rows have the lower case column names that Postgres gives.
const regulationRows = [
  { id: 1, name: '0001/2020', title: 'Reglugerð um hafnir', type: 'base' },
  { id: 2, name: '0002/2020', title: 'Reglugerð um vegi', type: 'amending' },
]
const chapterRows = [
  { regulationid: 2, title: 'Vegir', slug: '01a' },
  { regulationid: 1, title: 'Hafnir', slug: '01b' },
  { regulationid: 2, title: 'Umferð', slug: '02' },
]

const regulationNames = (count: number) =>
  Array.from({ length: count }, (_, i) => `${i + 1}`.padStart(4, '0') + '/2020')

describe('GET /regulations/optionsList', () => {
  let app: FastifyInstance
  let redis: ReturnType<typeof createInMemoryRedis>

  beforeEach(async () => {
    query.mockReset()
    query.mockImplementation(async (sql: string) =>
      sql.includes('Regulation_LawChapter') ? chapterRows : regulationRows,
    )
    redis = createInMemoryRedis()
    app = Fastify()
    app.decorate('redis', redis.client)
    app.register(regulationsRoutes)
    await app.ready()
  })

  afterEach(() => app.close())

  const getOptions = (names: Array<string>) =>
    app.inject({
      url: '/regulations/optionsList',
      query: { names: names.join(',') },
    })

  it('gives each regulation its own law chapters, in slug order', async () => {
    const res = await getOptions(['0001/2020', '0002/2020'])

    expect(res.json()).toEqual([
      {
        title: 'Reglugerð um hafnir',
        name: '0001/2020',
        type: 'base',
        migrated: false,
        lawChapters: [{ name: 'Hafnir', slug: '01b' }],
      },
      {
        title: 'Reglugerð um vegi',
        name: '0002/2020',
        type: 'amending',
        migrated: false,
        lawChapters: [
          { name: 'Vegir', slug: '01a' },
          { name: 'Umferð', slug: '02' },
        ],
      },
    ])
    expect(res.headers['cache-control']).toBe(
      'public, max-age=86400, immutable',
    )
  })

  it.each([1, 2, 171])('uses two queries for %i names', async (total) => {
    expect((await getOptions(regulationNames(total))).statusCode).toBe(200)

    expect(query).toHaveBeenCalledTimes(2)
  })

  it('looks up each regulation once and stores nothing in Redis', async () => {
    const res = await getOptions(['2/2020', '0001/2020', '0002-2020', 'abc'])

    expect(res.json()).toHaveLength(2)
    expect(query.mock.calls[0][1].replacements).toEqual({
      nameFilter: ['0002/2020', '0001/2020'],
    })
    expect(redis.entries()).toEqual([])
  })

  it('takes up to 500 different names', async () => {
    const names = regulationNames(500)

    expect((await getOptions([...names, '1/2020'])).statusCode).toBe(200)
  })

  it('answers 400 for more than 500 different names', async () => {
    const res = await getOptions(regulationNames(501))

    expect(res.statusCode).toBe(400)
    expect(res.json()).toEqual({ error: 'At most 500 names are allowed' })
    expect(res.headers['cache-control']).toBeUndefined()
    expect(query).not.toHaveBeenCalled()
  })

  it('gives an empty list without a query when no name is valid', async () => {
    expect((await getOptions(['abc'])).json()).toEqual([])
    expect(query).not.toHaveBeenCalled()
  })

  it('skips the law chapter query when no regulation is found', async () => {
    query.mockResolvedValue([])

    expect((await getOptions(['0009/2020'])).json()).toEqual([])
    expect(query).toHaveBeenCalledTimes(1)
  })

  it('answers 500 when the database fails', async () => {
    jest.spyOn(console, 'error').mockImplementationOnce(() => undefined)
    query.mockRejectedValueOnce(new Error('no connection'))

    expect((await getOptions(['0001/2020'])).statusCode).toBe(500)
  })
})

describe('GET /regulations/newest', () => {
  const TOTAL = 95 // four pages, five regulations on the last one

  let app: FastifyInstance
  let redis: ReturnType<typeof createInMemoryRedis>

  beforeEach(async () => {
    jest.spyOn(console, 'info').mockImplementation(() => undefined)
    count.mockReset()
    count.mockResolvedValue(TOTAL)
    findAll.mockReset()
    findAll.mockImplementation(async ({ offset, limit }) =>
      Array.from(
        { length: Math.max(0, Math.min(limit, TOTAL - offset)) },
        (_, i) => ({
          name: `${offset + i + 1}`.padStart(4, '0') + '/2020',
          ministryid: 1,
        }),
      ),
    )
    redis = createInMemoryRedis()
    app = Fastify()
    app.decorate('redis', redis.client)
    app.register(regulationsRoutes)
    await app.ready()
  })

  afterEach(() => app.close())

  const getPage = (page?: number | string) =>
    app.inject({
      url: '/regulations/newest',
      query: page === undefined ? {} : { page: String(page) },
    })

  it.each([
    { page: undefined, first: '0001/2020', length: 30 },
    { page: 2, first: '0031/2020', length: 30 },
    { page: 4, first: '0091/2020', length: 5 },
  ])(
    'gives page $page from the database first and then from the cache',
    async ({ page, first, length }) => {
      const res = await getPage(page)
      const again = await getPage(page)

      expect(res.json()).toMatchObject({
        page: page ?? 1,
        perPage: 30,
        totalPages: 4,
        totalItems: TOTAL,
      })
      expect(res.json().data).toHaveLength(length)
      expect(res.json().data[0]).toMatchObject({
        name: first,
        ministry: { slug: 'irn', name: 'Innviðir' },
      })
      expect(res.headers['cache-control']).toBe(
        'public, max-age=1800, immutable',
      )
      expect(again.json()).toEqual(res.json())
      expect(findAll).toHaveBeenCalledTimes(1)
    },
  )

  it('gives a page after the last one without a query or a Redis entry', async () => {
    const res = await getPage(5)

    expect(res.statusCode).toBe(200)
    expect(res.json()).toEqual({
      page: 5,
      perPage: 30,
      totalPages: 4,
      totalItems: TOTAL,
      data: [],
    })
    expect(res.headers['cache-control']).toBe('public, max-age=1800, immutable')
    expect(findAll).not.toHaveBeenCalled()
    // Only the total.
    expect(redis.entries()).toEqual([TOTAL])
  })

  describe('when the total is not known', () => {
    beforeEach(() => {
      jest.spyOn(console, 'error').mockImplementation(() => undefined)
      count.mockRejectedValue(new Error('no connection'))
    })

    it('still gives the page', async () => {
      findAll.mockResolvedValue([{ name: '0001/1990', ministryid: 1 }])

      const res = await getPage(100)

      expect(res.json()).toMatchObject({
        totalItems: 1000,
        data: [{ name: '0001/1990' }],
      })
    })

    it('reads no page above 2000', async () => {
      expect((await getPage(2000)).statusCode).toBe(200)
      expect(findAll).toHaveBeenCalledTimes(1)

      expect((await getPage(2001)).json().data).toEqual([])
      expect(findAll).toHaveBeenCalledTimes(1)
    })

    it('does not store an empty page', async () => {
      expect((await getPage(100)).json().data).toEqual([])
      expect(redis.entries()).toEqual([])
    })
  })

  it('answers 500 when the page cannot be read', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined)
    findAll.mockRejectedValue(new Error('no connection'))

    expect((await getPage(1)).statusCode).toBe(500)
  })
})
