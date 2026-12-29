import { randomBytes } from 'crypto'
import type { FastifyInstance } from 'fastify'
import { fastify as fast } from 'fastify'
import fs from 'fs'
import { get as httpGet } from 'http'
import { gunzipSync } from 'zlib'

import { getAllRegulations } from '../db/Regulations'
import { REBUILD_TIMEOUT } from '../utils/storedList'
import { regulationsRoutes } from './regulationsRoutes'

import fastifyBasicAuth from '@fastify/basic-auth'
import fastifyCompress from '@fastify/compress'

jest.mock('../db/Regulations', () => ({ getAllRegulations: jest.fn() }))

const mockGetAll = getAllRegulations as jest.Mock

const DIR = '/tmp/backup-json'
const HOUR_MS = 60 * 60 * 1000
const FULL = '/regulations/all/current/full'
const MINIMAL = '/regulations/all/current/minimal'
const EXTRA = '/regulations/all/extra'

const FULL_FILE = `${DIR}/all-current-full.json`
const EXTRA_FILE = `${DIR}/all-extra.json`

const LISTS = [
  { url: FULL, file: FULL_FILE, args: [{ full: true }] },
  { url: MINIMAL, file: `${DIR}/all-current-minimal.json`, args: [] },
  {
    url: EXTRA,
    file: EXTRA_FILE,
    args: [{ extra: true, includeRepealed: true }],
  },
]
const PUBLIC_LISTS = LISTS.filter(({ url }) => url !== EXTRA)

const authorization = `Basic ${Buffer.from('user:pass').toString('base64')}`

const removeFiles = () =>
  LISTS.forEach(({ file }) => {
    fs.rmSync(file, { force: true })
    fs.rmSync(`${file}.tmp`, { force: true, recursive: true })
  })

const writeFile = (file: string, data: unknown, ageMs = 0) => {
  fs.mkdirSync(DIR, { recursive: true })
  fs.writeFileSync(file, JSON.stringify(data))
  const time = new Date(Date.now() - ageMs)
  fs.utimesSync(file, time, time)
}

const maxAge = (header: unknown) =>
  Number(/^public, max-age=(\d+)$/.exec(String(header))?.[1])

describe('stored regulation lists', () => {
  let app: FastifyInstance

  beforeEach(() => {
    jest.resetAllMocks()
    jest.spyOn(console, 'info').mockImplementation()
    jest.spyOn(console, 'error').mockImplementation()
    removeFiles()
    app = fast()
    app.decorate('redis', null as never)
    app.register(fastifyBasicAuth, {
      validate: async (username, password) => {
        if (username !== 'user' || password !== 'pass') throw new Error('Noop')
      },
    })
    app.register(fastifyCompress, { global: true })
    app.register(regulationsRoutes)
  })

  afterEach(async () => {
    await app.close()
    removeFiles()
    jest.restoreAllMocks()
  })

  const get = (url: string, headers = {}) =>
    app.inject({ url, headers: { authorization, ...headers } })

  it.each(LISTS)(
    'GET $url builds the list once, then sends the file',
    async ({ url, file, args }) => {
      const list = [{ title: 'Reglugerð' }]
      mockGetAll.mockResolvedValue(list)

      const first = await get(url)
      const second = await get(url)

      for (const res of [first, second]) {
        expect(res.statusCode).toBe(200)
        expect(res.headers['content-type']).toBe(
          'application/json; charset=utf-8',
        )
        expect(res.headers['content-length']).toBe(
          String(Buffer.byteLength(JSON.stringify(list))),
        )
        expect(res.json()).toEqual(list)
      }
      expect(mockGetAll).toHaveBeenCalledTimes(1)
      expect(mockGetAll).toHaveBeenCalledWith(...args)
      expect(fs.existsSync(`${file}.tmp`)).toBe(false)
    },
  )

  it.each(LISTS)(
    'GET $url shares one rebuild between simultaneous requests',
    async ({ url }) => {
      let finish: (list: unknown) => void = () => undefined
      mockGetAll.mockReturnValue(new Promise((resolve) => (finish = resolve)))

      const requests = [1, 2, 3].map(() => get(url))
      await new Promise((resolve) => setTimeout(resolve, 50))
      finish([{ title: 'T' }])

      for (const res of await Promise.all(requests)) {
        expect(res.json()).toEqual([{ title: 'T' }])
      }
      expect(mockGetAll).toHaveBeenCalledTimes(1)
    },
  )

  it.each(LISTS)('GET $url answers with a compressed body', async (list) => {
    const data = [{ title: 'T'.repeat(200_000) }]
    writeFile(list.file, data)
    const res = await get(list.url, { 'accept-encoding': 'gzip' })
    expect(res.headers['content-encoding']).toBe('gzip')
    expect(res.headers['content-length']).toBeUndefined()
    expect(JSON.parse(gunzipSync(res.rawPayload).toString())).toEqual(data)
  })

  it.each(LISTS)('GET $url replaces an old file', async ({ url, file }) => {
    writeFile(file, ['old'], 7 * HOUR_MS)
    const close = jest.spyOn(fs, 'closeSync')
    // `writeFileSync` closes its file too, so check before the list is stored.
    mockGetAll.mockImplementation(async () => {
      expect(close).toHaveBeenCalledTimes(1)
      return ['new']
    })
    expect((await get(url)).json()).toEqual(['new'])
    expect(JSON.parse(fs.readFileSync(file, 'utf8'))).toEqual(['new'])
  })

  it.each(PUBLIC_LISTS)(
    'GET $url can be cached for as long as the file is fresh',
    async ({ url, file }) => {
      writeFile(file, [], 5 * HOUR_MS)
      const age = maxAge((await get(url)).headers['cache-control'])
      expect(age).toBeGreaterThan(3500)
      expect(age).toBeLessThanOrEqual(3600)
    },
  )

  it('sets no cache header on the list that needs a login', async () => {
    writeFile(EXTRA_FILE, [])
    const res = await get(EXTRA)
    expect(res.headers['cache-control']).toBeUndefined()
  })

  it.each(LISTS)(
    'GET $url answers 500 when the rebuild fails, then tries again',
    async ({ url }) => {
      mockGetAll.mockRejectedValueOnce(new Error('db'))
      const failed = await get(url)
      expect(failed.statusCode).toBe(500)
      expect(failed.headers['cache-control']).toBeUndefined()

      mockGetAll.mockResolvedValue([])
      expect((await get(url)).statusCode).toBe(200)
    },
  )

  it('still needs a login for the extra list', async () => {
    writeFile(EXTRA_FILE, [])
    expect((await app.inject(EXTRA)).statusCode).toBe(401)
  })

  it('sends the list from memory when it cannot be stored', async () => {
    // A directory in the way of the temporary file makes the write fail.
    fs.mkdirSync(`${FULL_FILE}.tmp`, { recursive: true })
    mockGetAll.mockResolvedValue([{ title: 'T' }])
    const res = await get(FULL)
    expect(res.statusCode).toBe(200)
    expect(res.json()).toEqual([{ title: 'T' }])
    expect(maxAge(res.headers['cache-control'])).toBe((6 * HOUR_MS) / 1000)
    expect(fs.existsSync(FULL_FILE)).toBe(false)
  })

  it('stops waiting for a rebuild that never finishes', async () => {
    await app.ready()
    jest.useFakeTimers({
      doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask', 'Date'],
    })
    try {
      let finish: (list: unknown) => void = () => undefined
      mockGetAll.mockReturnValueOnce(
        new Promise((resolve) => (finish = resolve)),
      )
      const stalled = [get(FULL), get(FULL)]
      while (!mockGetAll.mock.calls.length) {
        await new Promise((resolve) => setImmediate(resolve))
      }
      await jest.advanceTimersByTimeAsync(REBUILD_TIMEOUT)
      for (const res of await Promise.all(stalled)) {
        expect(res.statusCode).toBe(500)
      }
      expect(mockGetAll).toHaveBeenCalledTimes(1)

      // The late result is still stored, so the next request can use it.
      finish(['late'])
      await new Promise((resolve) => setImmediate(resolve))
      expect((await get(FULL)).json()).toEqual(['late'])

      fs.rmSync(FULL_FILE)
      mockGetAll.mockResolvedValueOnce(['new'])
      expect((await get(FULL)).json()).toEqual(['new'])
    } finally {
      jest.useRealTimers()
    }
  })

  it('logs a stored file that cannot be read', async () => {
    fs.mkdirSync(DIR, { recursive: true })
    fs.symlinkSync(FULL_FILE, FULL_FILE)
    const error = jest.fn()
    app.addHook('onRequest', async (_req, res) => {
      res.log.error = error
    })
    mockGetAll.mockResolvedValue([])
    expect((await get(FULL)).statusCode).toBe(200)
    expect(error).toHaveBeenCalledWith(
      expect.objectContaining({ path: 'backup-json/all-current-full.json' }),
      'unable to read stored regulation list',
    )
  })

  it.each(['identity', 'gzip'])(
    'closes the file when the client disconnects (%s)',
    async (encoding) => {
      writeFile(FULL_FILE, [randomBytes(10_000_000).toString('hex')])
      const close = jest.spyOn(fs, 'close')
      const base = await app.listen({ port: 0 })
      const closed = new Promise<void>((resolve) => {
        const original = fs.createReadStream
        jest.spyOn(fs, 'createReadStream').mockImplementation((...args) => {
          const stream = original(...args)
          stream.on('close', resolve)
          return stream
        })
      })
      await new Promise<void>((resolve, reject) => {
        const request = httpGet(
          base + FULL,
          { headers: { 'accept-encoding': encoding } },
          (res) => {
            expect(res.statusCode).toBe(200)
            expect(close).not.toHaveBeenCalled()
            request.destroy()
            resolve()
          },
        )
        request.on('error', reject)
      })
      await closed
      expect(close).toHaveBeenCalledTimes(1)
    },
  )
})
