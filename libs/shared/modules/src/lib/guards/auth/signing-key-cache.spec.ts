import { type SigningKey, SigningKeyNotFoundError } from 'jwks-rsa'

import {
  FAILED_FETCH_COOLDOWN_MS,
  FETCH_DEADLINE_MS,
  KEY_SET_MAX_AGE_MS,
  KEY_SET_REFRESH_AGE_MS,
  SigningKeyCache,
  UNKNOWN_KEY_COOLDOWN_MS,
} from './signing-key-cache'

const key = (kid: string) => ({ kid }) as SigningKey

describe('SigningKeyCache', () => {
  const fetchKeys = jest.fn()
  let cache: SigningKeyCache

  beforeEach(() => {
    jest.useFakeTimers()
    fetchKeys.mockReset().mockResolvedValue([key('a'), key('b')])
    cache = new SigningKeyCache(fetchKeys)
  })

  afterEach(() => jest.useRealTimers())

  it('serves every key in the set from one request', async () => {
    await expect(cache.getSigningKey('a')).resolves.toEqual(key('a'))
    await expect(cache.getSigningKey('b')).resolves.toEqual(key('b'))
    expect(fetchKeys).toHaveBeenCalledTimes(1)
  })

  it('shares one request between concurrent callers', async () => {
    await Promise.all([cache.getSigningKey('a'), cache.getSigningKey('b')])
    expect(fetchKeys).toHaveBeenCalledTimes(1)
  })

  it('serves a known key without a request until the refresh age', async () => {
    await cache.getSigningKey('a')
    jest.advanceTimersByTime(KEY_SET_REFRESH_AGE_MS - 1)

    await expect(cache.getSigningKey('a')).resolves.toEqual(key('a'))
    expect(fetchKeys).toHaveBeenCalledTimes(1)
  })

  it('refreshes in the background and keeps serving when that fails', async () => {
    await cache.getSigningKey('a')
    jest.advanceTimersByTime(KEY_SET_REFRESH_AGE_MS)
    fetchKeys.mockRejectedValueOnce(new Error('connect ECONNRESET'))

    await expect(cache.getSigningKey('a')).resolves.toEqual(key('a'))
    expect(fetchKeys).toHaveBeenCalledTimes(2)

    await jest.advanceTimersByTimeAsync(FAILED_FETCH_COOLDOWN_MS)
    await expect(cache.getSigningKey('a')).resolves.toEqual(key('a'))
    expect(fetchKeys).toHaveBeenCalledTimes(3)

    // The third fetch succeeded, so the set is new past its first maximum age
    await jest.advanceTimersByTimeAsync(KEY_SET_REFRESH_AGE_MS - 1)
    await expect(cache.getSigningKey('a')).resolves.toEqual(key('a'))
    expect(fetchKeys).toHaveBeenCalledTimes(3)
  })

  it('keeps the held set when a refresh fails', async () => {
    await cache.getSigningKey('a')
    jest.advanceTimersByTime(UNKNOWN_KEY_COOLDOWN_MS)
    fetchKeys.mockRejectedValue(new Error('connect ECONNRESET'))

    await expect(cache.getSigningKey('c')).rejects.toThrow('ECONNRESET')
    await expect(cache.getSigningKey('a')).resolves.toEqual(key('a'))
  })

  it('does not wait for a background refresh that hangs', async () => {
    await cache.getSigningKey('a')
    jest.advanceTimersByTime(KEY_SET_REFRESH_AGE_MS)
    fetchKeys.mockReturnValueOnce(new Promise(() => undefined))

    await expect(cache.getSigningKey('a')).resolves.toEqual(key('a'))
    await expect(cache.getSigningKey('b')).resolves.toEqual(key('b'))
  })

  it('fetches the set again when it reaches its maximum age', async () => {
    await cache.getSigningKey('a')
    jest.advanceTimersByTime(KEY_SET_MAX_AGE_MS)
    fetchKeys.mockResolvedValue([key('b')])

    await expect(cache.getSigningKey('a')).rejects.toThrow(
      SigningKeyNotFoundError,
    )
    expect(fetchKeys).toHaveBeenCalledTimes(2)
  })

  it('picks up a new key before the set reaches its maximum age', async () => {
    await cache.getSigningKey('a')
    jest.advanceTimersByTime(UNKNOWN_KEY_COOLDOWN_MS)
    fetchKeys.mockResolvedValue([key('a'), key('c')])

    await expect(cache.getSigningKey('c')).resolves.toEqual(key('c'))
  })

  it('recovers after a failed request', async () => {
    fetchKeys.mockRejectedValueOnce(new Error('connect ECONNREFUSED'))

    await expect(cache.getSigningKey('a')).rejects.toThrow('ECONNREFUSED')
    jest.advanceTimersByTime(FAILED_FETCH_COOLDOWN_MS - 1)
    await expect(cache.getSigningKey('a')).rejects.toThrow('ECONNREFUSED')
    expect(fetchKeys).toHaveBeenCalledTimes(1)

    jest.advanceTimersByTime(1)
    await expect(cache.getSigningKey('a')).resolves.toEqual(key('a'))
  })

  it('gives up on a request at the deadline and recovers', async () => {
    fetchKeys.mockReturnValueOnce(new Promise(() => undefined))

    const first = expect(cache.getSigningKey('a')).rejects.toThrow('timed out')
    await jest.advanceTimersByTimeAsync(FETCH_DEADLINE_MS)
    await first

    jest.advanceTimersByTime(FAILED_FETCH_COOLDOWN_MS)
    await expect(cache.getSigningKey('a')).resolves.toEqual(key('a'))
  })

  it('accepts a missing key id only when the set has a single key', async () => {
    await expect(cache.getSigningKey()).rejects.toThrow(SigningKeyNotFoundError)

    fetchKeys.mockResolvedValue([key('a')])
    await expect(
      new SigningKeyCache(fetchKeys).getSigningKey(),
    ).resolves.toEqual(key('a'))
  })
})
