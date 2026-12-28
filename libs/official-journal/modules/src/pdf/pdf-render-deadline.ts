import { TimeoutError } from 'puppeteer'

/** How long a page gets to close before `overrun` fires. */
const CLOSE_GRACE_MS = 5_000

/** One time limit for a whole render, all attempts included. */
export class PdfRenderDeadline {
  private readonly passedController = new AbortController()
  private readonly overrunController = new AbortController()
  private readonly endsAt: number
  private timer: NodeJS.Timeout

  constructor(ms: number) {
    this.endsAt = Date.now() + ms
    this.timer = setTimeout(() => {
      this.timer = setTimeout(
        () => this.overrunController.abort(),
        CLOSE_GRACE_MS,
      )
      this.passedController.abort(
        new TimeoutError(`PDF not ready within ${ms} ms`),
      )
    }, ms)
  }

  /** Fires when the time is up. */
  get passed(): AbortSignal {
    return this.passedController.signal
  }

  /** Fires when the render has still not ended a little later. */
  get overrun(): AbortSignal {
    return this.overrunController.signal
  }

  /** A timeout is final, and so is an error with no time left for the delay. */
  canRetry(error: unknown, delay: number): boolean {
    return !(error instanceof TimeoutError) && Date.now() + delay < this.endsAt
  }

  /** Settles like `work`, or fails when the time is up first. */
  async race<T>(work: Promise<T>): Promise<T> {
    const passed = new Promise<never>((_, reject) => {
      this.passed.addEventListener('abort', () => reject(this.passed.reason))
    })
    return Promise.race([work, passed])
  }

  clear(): void {
    clearTimeout(this.timer)
  }
}
