import Fastify, { FastifyInstance } from 'fastify'

import { createInMemoryRedis } from '../utils/inMemoryRedis.testing'

const findAll = jest.fn()

jest.mock('../models', () => ({
  DB_Ministry: { findAll: (...args: Array<unknown>) => findAll(...args) },
}))

import { cacheRoutes } from './cacheRoutes'
import { ministryRoutes } from './ministryRoutes'

import fastifyBasicAuth from '@fastify/basic-auth'

const rows = [
  { id: 3, slug: 'fsr', name: 'Forsætisráðuneyti', order: 1 },
  { id: 1, slug: 'dmr', name: 'Dómsmálaráðuneyti', order: 2 },
  { id: 2, slug: 'fjr', name: 'Fjármálaráðuneyti', order: 2 },
]

const fullList = [
  { slug: 'fsr', name: 'Forsætisráðuneyti', order: 1 },
  { slug: 'dmr', name: 'Dómsmálaráðuneyti', order: 2 },
  { slug: 'fjr', name: 'Fjármálaráðuneyti', order: 2 },
]

describe('GET /api/v1/ministries', () => {
  let app: FastifyInstance
  let redis: ReturnType<typeof createInMemoryRedis>

  const start = async (withRedis = true) => {
    app = Fastify()
    if (withRedis) {
      app.decorate('redis', redis.client)
    }
    // The credentials check is covered in server.smoke.test.ts.
    app.register(fastifyBasicAuth, {
      validate: (_username, _password, _req, _reply, done) => done(),
    })
    app.register(ministryRoutes, { prefix: '/api/v1' })
    app.register(cacheRoutes, { prefix: '/api/v1' })
    await app.ready()
  }

  const getList = (query = '') =>
    app.inject({ method: 'GET', url: `/api/v1/ministries${query}` })

  beforeEach(() => {
    findAll.mockReset()
    findAll.mockResolvedValue(rows.map((row) => ({ get: () => row })))
    redis = createInMemoryRedis()
  })

  afterEach(() => app.close())

  it('gives the full list without ids from the database first and then from the cache', async () => {
    await start()

    const first = await getList()
    const second = await getList()

    expect(first.json()).toEqual(fullList)
    expect(second.json()).toEqual(fullList)
    expect(first.headers['cache-control']).toBe(
      'public, max-age=3600, immutable',
    )
    expect(findAll).toHaveBeenCalledTimes(1)
  })

  it('gives the matching ministries in list order', async () => {
    await start()

    expect((await getList('?slugs=fjr,fsr')).json()).toEqual([
      { slug: 'fsr', name: 'Forsætisráðuneyti', order: 1 },
      { slug: 'fjr', name: 'Fjármálaráðuneyti', order: 2 },
    ])
  })

  it('gives an empty list for unknown slugs', async () => {
    await start()

    expect((await getList('?slugs=xyz')).json()).toEqual([])
  })

  it('gives the full list when slugs is empty', async () => {
    await start()

    expect((await getList('?slugs=')).json()).toEqual(fullList)
  })

  it('caches only the full list, and gives it after a filtered request', async () => {
    await start()

    await getList('?slugs=fsr')
    await getList('?slugs=dmr,fjr')

    expect(redis.entries()).toEqual([rows])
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
    expect((await getList('?slugs=dmr')).json()).toEqual([
      { slug: 'dmr', name: 'Dómsmálaráðuneyti', order: 2 },
    ])
  })

  it('answers 500 when the database fails', async () => {
    await start()
    jest.spyOn(console, 'error').mockImplementationOnce(() => undefined)
    findAll.mockRejectedValueOnce(new Error('no connection'))

    expect((await getList()).statusCode).toBe(500)
    expect(redis.entries()).toEqual([])
  })

  it('reads the list from the database again after DELETE /api/v1/cache/ministries', async () => {
    await start()
    await getList()
    await redis.client.set('ministries-fsr', '[]')
    await redis.client.set('lawchapters:all', '[]')

    const res = await app.inject({
      method: 'DELETE',
      url: '/api/v1/cache/ministries',
      headers: {
        authorization: 'Basic ' + Buffer.from('user:pass').toString('base64'),
      },
    })

    expect(res.json()).toEqual({ deleted: 2 })
    expect(redis.entries()).toEqual([[]])
    expect((await getList()).json()).toEqual(fullList)
    expect(findAll).toHaveBeenCalledTimes(2)
  })
})
