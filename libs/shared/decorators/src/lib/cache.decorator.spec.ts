import { createCache } from 'cache-manager'

import { ResultWrapper } from '@dmr.is/types'

const MINUTE = 60_000

/** Apps without request transactions, such as the Official Journal. */
describe('Cacheable without a CLS namespace', () => {
  const cache = createCache()
  const enabled = process.env.ENABLE_REDIS
  const load = jest.fn<Promise<ResultWrapper<string>>, []>()

  let service: { categories: () => Promise<ResultWrapper<string>> }
  let key: string

  const entry = () => cache.get<{ data: string; exp: number }>(key)

  beforeEach(async () => {
    // Read when the decorator is applied.
    process.env.ENABLE_REDIS = 'true'
    const { Cacheable } = await import('./cache.decorator')
    class Service {
      readonly cacheManager = cache

      @Cacheable()
      categories() {
        return load()
      }
    }
    service = new Service()

    await cache.clear()
    load.mockReset().mockResolvedValueOnce(ResultWrapper.ok('cached'))
    const set = jest.spyOn(cache, 'set')
    expect(ResultWrapper.unwrap(await service.categories())).toBe('cached')
    key = set.mock.calls[0][0]
    set.mockRestore()

    // Within the last minute, in which a hit refreshes the entry.
    const exp = Date.now() + MINUTE / 2
    await cache.set(key, { data: 'cached', exp }, MINUTE / 2)
  })

  afterAll(() => {
    process.env.ENABLE_REDIS = enabled
  })

  it('answers from the cache and then replaces an entry close to expiry', async () => {
    let finish!: (value: ResultWrapper<string>) => void
    load.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)))

    // Answers although the refresh has not finished.
    expect(ResultWrapper.unwrap(await service.categories())).toBe('cached')
    await new Promise((resolve) => setTimeout(resolve, 10))
    expect(load).toHaveBeenCalledTimes(2)
    expect((await entry())?.data).toBe('cached')

    finish(ResultWrapper.ok('fresh'))
    await new Promise((resolve) => setTimeout(resolve, 10))

    const refreshed = await entry()
    expect(refreshed?.data).toBe('fresh')
    expect(refreshed?.exp).toBeGreaterThan(Date.now() + 4 * MINUTE)
  })

  it('keeps the cached value when the refresh fails', async () => {
    load.mockRejectedValueOnce(new Error('database down'))

    expect(ResultWrapper.unwrap(await service.categories())).toBe('cached')
    await new Promise((resolve) => setTimeout(resolve, 10))

    expect(load).toHaveBeenCalledTimes(2)
    expect((await entry())?.data).toBe('cached')
  })
})
