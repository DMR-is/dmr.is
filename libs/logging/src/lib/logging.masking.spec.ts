/**
 * @jest-environment node
 */
import { Writable } from 'node:stream'

import type * as LoggingModule from './logging'

// Drives the real format chain from logging.ts through a capturing transport,
// so these hold whatever the masking is built from.
const ENV = process.env

const loadLogger = async (nodeEnv: 'production' | 'development') => {
  jest.resetModules()
  process.env = { ...ENV, NODE_ENV: nodeEnv }
  delete process.env['LOG_LEVEL']

  const { logger, getLogger }: typeof LoggingModule = await import('./logging')
  const { transports } = await import('winston')

  const lines: Array<string> = []
  const stream = new Writable({
    write(chunk, _encoding, callback) {
      lines.push(chunk.toString().replace(/\n$/, ''))
      callback()
    },
  })
  logger.clear().add(new transports.Stream({ stream }))

  return { log: getLogger('MaskingSpec'), lines }
}

// Lets the logger's pipe to the transport drain.
const flush = () => new Promise((resolve) => setImmediate(resolve))

// Synthetic: matches the pattern and isPerson (day 01, month 01), and its
// 010130 prefix is on the lint rule's list of fake national IDs.
const ID = '0101302399'

afterAll(() => {
  process.env = ENV
})

describe('logging in production', () => {
  let log: Awaited<ReturnType<typeof loadLogger>>['log']
  let lines: Array<string>

  // Once per mode: each load registers process exception handlers.
  beforeAll(async () => {
    ;({ log, lines } = await loadLogger('production'))
  })

  beforeEach(() => {
    lines.length = 0
    process.env['NODE_ENV'] = 'production'
  })

  afterEach(() => {
    jest.useRealTimers()
  })

  const lastLine = async () => {
    await flush()
    return lines[lines.length - 1]
  }

  it('masks the standalone ID, not the same digits inside a longer token', async () => {
    log.info('ref1801000000 1801000000', { note: 'ref1801000000 1801000000' })
    const parsed = JSON.parse(await lastLine())
    expect(parsed.message).toBe('ref1801000000 --MASKED--')
    expect(parsed.note).toBe('ref1801000000 --MASKED--')
  })

  it.each([
    '2027-01-26T21:46:39.000Z',
    '2027-01-26T21:46:40.000Z',
    '2027-06-14T19:06:39.000Z',
    '2027-06-14T19:06:40.000Z',
  ])('stays valid JSON when logging Unix seconds at %s', async (now) => {
    jest.useFakeTimers({
      now: new Date(now),
      doNotFake: ['setImmediate', 'nextTick', 'queueMicrotask'],
    })
    const exp = Math.floor(Date.now() / 1000)
    log.info('Token', { exp, iat: exp })
    const parsed = JSON.parse(await lastLine())
    expect(parsed.timestamp).toBe(now)
    expect(parsed.exp).toBe(exp)
    expect(parsed.iat).toBe(exp)
  })

  it('masks IDs in the message and in metadata strings', async () => {
    log.info(`Looked up ${ID}`, { request: `GET /users/010130-2399` })
    const line = await lastLine()
    expect(line).not.toContain(ID)
    expect(line).not.toContain('010130-2399')
    const parsed = JSON.parse(line)
    expect(parsed.message).toBe('Looked up --MASKED--')
    expect(parsed.request).toBe('GET /users/--MASKED--')
  })

  it('masks addresses after a newline without corrupting JSON escapes', async () => {
    log.info('Contact:\njon@example.is', {
      request: { body: { contactEmail: 'jon@example.is', system: 'Kerfi' } },
      replies: { 'jon@example.is': 1 },
    })
    const line = await lastLine()
    expect(line).not.toContain('@example.is')
    expect(JSON.parse(line)).toMatchObject({
      message: 'Contact:\n--MASKED--',
      request: { body: { contactEmail: '--MASKED--', system: 'Kerfi' } },
      replies: { '--MASKED--': 1 },
    })
  })

  it('masks both structured recipients and plain addresses', async () => {
    log.info('Sent', {
      to: [{ name: 'Jón', address: 'jon@example.is' }, 'x@example.com'],
    })
    expect(JSON.parse(await lastLine()).to).toEqual([
      { name: 'Jón', address: '--MASKED--' },
      '--MASKED--',
    ])
  })

  it('masks an address with an ID as its local part in full', async () => {
    log.info('Sent', { to: '0101307789@example.is' })
    expect(JSON.parse(await lastLine()).to).toBe('--MASKED--')
  })

  it('masks IDs in nested metadata', async () => {
    log.info('Nested', { user: { profile: { note: `kt ${ID}` }, ids: [ID] } })
    const parsed = JSON.parse(await lastLine())
    expect(parsed.user.profile.note).toBe('kt --MASKED--')
    expect(parsed.user.ids).toEqual(['--MASKED--'])
  })

  it('masks the established PII fields without changing nulls or numbers', async () => {
    log.info('Fields', {
      rows: [
        { nationalId: ID, ssn: ID },
        { national_id: ID, kennitala: ID },
      ],
      empty: null,
      count: 42,
    })
    expect(JSON.parse(await lastLine())).toMatchObject({
      rows: [
        { nationalId: '--MASKED--', ssn: '--MASKED--' },
        { national_id: '--MASKED--', kennitala: '--MASKED--' },
      ],
      empty: null,
      count: 42,
    })
  })

  it('masks an ID-shaped number under a PII field but not elsewhere', async () => {
    log.info('Numeric', {
      user: { nationalId: 1012901234, kennitala: 1012901234 },
      exp: 1012901234,
    })
    const line = await lastLine()
    expect(line).not.toContain('"nationalId":1012901234')
    expect(JSON.parse(line)).toMatchObject({
      user: { nationalId: '--MASKED--', kennitala: '--MASKED--' },
      exp: 1012901234,
    })
  })

  it('masks ID-shaped object keys', async () => {
    log.info('Lookups', { results: { [ID]: 'found' } })
    const line = await lastLine()
    expect(line).not.toContain(ID)
    expect(JSON.parse(line).results).toEqual({ '--MASKED--': 'found' })
  })

  it('masks an ID in a logged Error message and stack', async () => {
    log.error(new Error(`request to /users/${ID} failed`))
    const line = await lastLine()
    expect(line).not.toContain(ID)
    const parsed = JSON.parse(line)
    expect(parsed.message).toBe('request to /users/--MASKED-- failed')
    expect(parsed.stack).toContain('--MASKED--')
  })

  it('preserves the existing enumerable fields of nested errors', async () => {
    const error = Object.assign(new Error('private'), {
      code: 'E_TIMEOUT',
      status: 408,
      note: ID,
    })
    Object.defineProperty(error, 'cause', { value: 'private' })
    log.error('Lookup failed', { error })
    const parsed = JSON.parse(await lastLine())
    expect(parsed.error).toEqual({
      code: 'E_TIMEOUT',
      status: 408,
      note: '--MASKED--',
    })
  })

  it('writes a circular object as [Circular] without throwing', async () => {
    const cyclic: Record<string, unknown> = { name: 'loop' }
    cyclic['self'] = cyclic
    expect(() => log.info('Cyclic', { cyclic })).not.toThrow()
    const parsed = JSON.parse(await lastLine())
    expect(parsed.cyclic).toEqual({ name: 'loop', self: '[Circular]' })
  })

  it('writes a circular object with an ID-shaped key without leaking it', async () => {
    const cyclic: Record<string, unknown> = {}
    cyclic[ID] = cyclic
    expect(() => log.info('Cyclic', { cyclic })).not.toThrow()
    const line = await lastLine()
    expect(line).not.toContain(ID)
    expect(JSON.parse(line).cyclic).toEqual({ '--MASKED--': '[Circular]' })
  })

  it('writes BigInt as a string, masking an ID-shaped one', async () => {
    log.info('Big', {
      big: BigInt('12345678901234567890'),
      id: BigInt('1801000000'),
    })
    expect(JSON.parse(await lastLine())).toMatchObject({
      big: '12345678901234567890',
      id: '--MASKED--',
    })
  })
})

describe('logging in development', () => {
  it('marks IDs in the rendered line, once each, at the standalone occurrence', async () => {
    const { log, lines } = await loadLogger('development')
    log.info(`Looked up ${ID} ref1801000000 1801000000 jon@example.is`, {
      nationalId: ID,
      exp: 1801000000,
    })
    await flush()
    const line = lines[lines.length - 1]
    expect(line).toContain(
      `Looked up **REMOVE_PII: ${ID}** ref1801000000 **REMOVE_PII: 1801000000**`,
    )
    expect(
      line.match(new RegExp(`\\*\\*REMOVE_PII: ${ID}\\*\\*`, 'g')),
    ).toHaveLength(2)
    expect(line).toContain('**REMOVE_PII: jon@example.is**')
    expect(line).not.toContain('REMOVE_PII: **REMOVE_PII')
  })
})
