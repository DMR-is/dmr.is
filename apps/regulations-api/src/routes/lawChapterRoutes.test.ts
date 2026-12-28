import Fastify, { FastifyInstance } from 'fastify'

import { createInMemoryRedis } from '../utils/inMemoryRedis.testing'

const findAll = jest.fn()

jest.mock('../models', () => ({
  DB_LawChapter: { findAll: (...args: Array<unknown>) => findAll(...args) },
}))
jest.mock('../utils/sequelize', () => ({}))

import { lawChapterRoutes } from './lawChapterRoutes'

const rows = [
  { id: 1, slug: '01', title: 'Stjórnskipun' },
  { id: 2, slug: '01a', title: 'Kosningar', parentId: 1 },
  { id: 3, slug: '02', title: 'Kirkjumál' },
  { id: 4, slug: '02a', title: 'Prestar', parentId: 3 },
]

const fullList = [
  { name: 'Stjórnskipun', slug: '01' },
  { name: 'Stjórnskipun - Kosningar', slug: '01a' },
  { name: 'Kirkjumál', slug: '02' },
  { name: 'Kirkjumál - Prestar', slug: '02a' },
]

describe('GET /api/v1/lawchapters', () => {
  let app: FastifyInstance
  let redis: ReturnType<typeof createInMemoryRedis>

  const start = async (withRedis = true) => {
    app = Fastify()
    if (withRedis) {
      app.decorate('redis', redis.client)
    }
    app.register(lawChapterRoutes, { prefix: '/api/v1' })
    await app.ready()
  }

  const getList = (query = '') =>
    app.inject({ method: 'GET', url: `/api/v1/lawchapters${query}` })

  beforeEach(() => {
    findAll.mockReset()
    findAll.mockResolvedValue(rows)
    redis = createInMemoryRedis()
  })

  afterEach(() => app.close())

  it('gives the full list from the database first and then from the cache', async () => {
    await start()

    const first = await getList()
    const second = await getList()

    expect(first.json()).toEqual(fullList)
    expect(second.json()).toEqual(fullList)
    expect(first.headers['cache-control']).toBe(
      'public, max-age=86400, immutable',
    )
    expect(findAll).toHaveBeenCalledTimes(1)
  })

  it('gives the matching chapters in list order, named as in the full list', async () => {
    await start()

    const res = await getList('?slugs=02a,01a')

    expect(res.json()).toEqual([
      { name: 'Stjórnskipun - Kosningar', slug: '01a' },
      { name: 'Kirkjumál - Prestar', slug: '02a' },
    ])
  })

  it('gives an empty list for unknown slugs', async () => {
    await start()

    expect((await getList('?slugs=99')).json()).toEqual([])
  })

  it('gives the full list when slugs is empty', async () => {
    await start()

    expect((await getList('?slugs=')).json()).toEqual(fullList)
  })

  it('caches only the full list, and gives it after a filtered request', async () => {
    await start()

    await getList('?slugs=01')
    await getList('?slugs=02,02a')

    expect(redis.entries()).toEqual([fullList])
    expect((await getList()).json()).toEqual(fullList)
    expect(findAll).toHaveBeenCalledTimes(1)
  })

  it('does not cache an empty result from the database', async () => {
    await start()
    findAll.mockResolvedValueOnce([])

    expect((await getList()).json()).toEqual([])
    expect(redis.entries()).toEqual([])
    expect((await getList()).json()).toEqual(fullList)
  })

  it('works without Redis', async () => {
    await start(false)

    expect((await getList()).json()).toEqual(fullList)
    expect((await getList('?slugs=02')).json()).toEqual([
      { name: 'Kirkjumál', slug: '02' },
    ])
  })

  it('answers 500 when the database fails', async () => {
    await start()
    jest.spyOn(console, 'error').mockImplementationOnce(() => undefined)
    findAll.mockRejectedValueOnce(new Error('no connection'))

    expect((await getList()).statusCode).toBe(500)
    expect(redis.entries()).toEqual([])
  })
})
