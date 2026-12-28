export class SemaphoreQueueFullError extends Error {
  constructor(maxQueued: number) {
    super(`Semaphore queue is full (max ${maxQueued} waiting)`)
    this.name = 'SemaphoreQueueFullError'
  }
}

/**
 * Bounds how many callers may hold a slot at once, with a cap on how many may
 * wait for one. Callers past both caps are rejected at once, so the caller can
 * answer 503 instead of piling up work.
 *
 * Framework-free: mapping the error to an HTTP status belongs to the caller.
 * One instance is one gate, so share the instance to share the limit.
 */
export class Semaphore {
  private active = 0
  private readonly waiters: Array<() => void> = []

  constructor(
    private readonly maxConcurrent: number,
    private readonly maxQueued: number,
  ) {
    // `Number.isInteger` rather than `< 1`, because `NaN < 1` is false: a
    // `NaN` limit would construct cleanly and then make every
    // `active < maxConcurrent` comparison false, wedging every acquire in the
    // queue and shedding the lot.
    if (!Number.isInteger(maxConcurrent) || maxConcurrent < 1) {
      throw new Error('maxConcurrent must be an integer >= 1')
    }
    if (!Number.isInteger(maxQueued) || maxQueued < 0) {
      throw new Error('maxQueued must be an integer >= 0')
    }
  }

  get activeCount(): number {
    return this.active
  }

  get queuedCount(): number {
    return this.waiters.length
  }

  /**
   * Acquire a slot. Resolves to a release function the caller MUST invoke
   * (in a `finally`) exactly once. Throws {@link SemaphoreQueueFullError}
   * immediately when both the active slots and the wait queue are full.
   */
  async acquire(): Promise<() => void> {
    if (this.active < this.maxConcurrent) {
      this.active++
      return this.makeRelease()
    }

    if (this.waiters.length >= this.maxQueued) {
      throw new SemaphoreQueueFullError(this.maxQueued)
    }

    await new Promise<void>((resolve) => this.waiters.push(resolve))
    // Resumed by release(), which hands its slot straight over — `active` is
    // deliberately not re-incremented here (the slot count is unchanged).
    return this.makeRelease()
  }

  private makeRelease(): () => void {
    let released = false
    return () => {
      if (released) return
      released = true
      const next = this.waiters.shift()
      if (next) {
        // Hand the slot directly to the next waiter — active stays constant.
        next()
      } else {
        this.active--
      }
    }
  }
}
