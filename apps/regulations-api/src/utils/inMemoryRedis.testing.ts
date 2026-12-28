import { FastifyRedis } from '@fastify/redis'

/** The part of Redis that `utils/cache` uses, kept in memory for route tests. */
export const createInMemoryRedis = () => {
  const store = new Map<string, string>()

  const client = {
    get: async (key: string) => store.get(key) ?? null,
    set: async (key: string, value: string) => {
      store.set(key, value)
      return 'OK'
    },
    del: async (...keys: Array<string>) =>
      keys.filter((key) => store.delete(key)).length,
    // Supports patterns that end with a single `*`.
    scan: async (_cursor: string, _match: 'MATCH', pattern: string) => [
      '0',
      [...store.keys()].filter((key) =>
        key.startsWith(pattern.replace(/\*$/, '')),
      ),
    ],
  } as unknown as FastifyRedis

  return {
    client,
    /** The parsed value of every entry. */
    entries: () => [...store.values()].map((value) => JSON.parse(value)),
  }
}
