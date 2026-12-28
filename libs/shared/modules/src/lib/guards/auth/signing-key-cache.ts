import { JwksError, type SigningKey, SigningKeyNotFoundError } from 'jwks-rsa'

export const KEY_SET_MAX_AGE_MS = 10 * 60 * 1000
export const KEY_SET_REFRESH_AGE_MS = 5 * 60 * 1000
export const UNKNOWN_KEY_COOLDOWN_MS = 30 * 1000
export const FAILED_FETCH_COOLDOWN_MS = 1000
export const FETCH_DEADLINE_MS = 5 * 1000

/**
 * Keeps the identity server's whole key set in memory, so a known key is served
 * without a request. The set is refreshed in the background halfway through its
 * lifetime, so a failed fetch has minutes to be retried before anyone waits for
 * it. Callers wait only when the set is empty or too old, or when a key is missing
 * from it and the last fetch is not recent. A failed fetch is retried after a
 * second.
 */
export class SigningKeyCache {
  private keys: SigningKey[] = []
  private fetchedAt = -Infinity
  private failure?: { at: number; error: unknown }
  private pending?: Promise<void>

  constructor(private readonly fetchKeys: () => Promise<SigningKey[]>) {}

  async getSigningKey(kid?: string): Promise<SigningKey> {
    if (this.age() >= KEY_SET_MAX_AGE_MS) {
      await this.refresh()
    }

    let key = this.find(kid)
    if (!key && this.age() >= UNKNOWN_KEY_COOLDOWN_MS) {
      await this.refresh()
      key = this.find(kid)
    }

    if (!key) {
      throw new SigningKeyNotFoundError('Unable to find a matching signing key')
    }

    if (this.age() >= KEY_SET_REFRESH_AGE_MS) {
      // The held set is still valid. If it expires first, the error reaches the
      // callers that wait for the next fetch
      this.refresh().catch(() => undefined)
    }
    return key
  }

  private age(): number {
    return Date.now() - this.fetchedAt
  }

  // A token without a key id is only unambiguous when there is a single key
  private find(kid?: string): SigningKey | undefined {
    if (kid === undefined) {
      return this.keys.length === 1 ? this.keys[0] : undefined
    }
    return this.keys.find((key) => key.kid === kid)
  }

  // Concurrent callers share one request
  private refresh(): Promise<void> {
    if (
      this.failure &&
      Date.now() - this.failure.at < FAILED_FETCH_COOLDOWN_MS
    ) {
      return Promise.reject(this.failure.error)
    }

    this.pending ??= this.load().finally(() => {
      this.pending = undefined
    })
    return this.pending
  }

  // Callers wait on one request, so it must always settle. The client's own
  // timeout does not cover a response that stops halfway
  private async fetchWithDeadline(): Promise<SigningKey[]> {
    let timer: NodeJS.Timeout | undefined
    const deadline = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(
        () => reject(new JwksError('Fetching the signing keys timed out')),
        FETCH_DEADLINE_MS,
      )
    })

    try {
      return await Promise.race([this.fetchKeys(), deadline])
    } finally {
      clearTimeout(timer)
    }
  }

  private async load(): Promise<void> {
    try {
      this.keys = await this.fetchWithDeadline()
      this.fetchedAt = Date.now()
      this.failure = undefined
    } catch (error) {
      this.failure = { at: Date.now(), error }
      throw error
    }
  }
}
