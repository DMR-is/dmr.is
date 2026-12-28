export class QueueFullError extends Error {
  constructor() {
    super('Too many jobs waiting')
    this.name = 'QueueFullError'
  }
}

/**
 * Returns a function that runs a job as soon as fewer than `limits.running`
 * are running. It rejects with a `QueueFullError` if `limits.waiting` jobs are
 * already waiting for that.
 */
export const createQueue = (limits: { running: number; waiting: number }) => {
  let running = 0
  const waiting: Array<() => void> = []

  return async <T>(job: () => Promise<T>): Promise<T> => {
    if (running < limits.running) {
      running++
    } else if (waiting.length < limits.waiting) {
      await new Promise<void>((resolve) => waiting.push(resolve))
    } else {
      throw new QueueFullError()
    }

    try {
      return await job()
    } finally {
      const startNext = waiting.shift()
      if (startNext) {
        // The next job takes over this place, so `running` stays the same.
        startNext()
      } else {
        running--
      }
    }
  }
}
