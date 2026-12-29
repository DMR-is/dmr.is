import { createQueue, QueueFullError } from './job-queue'

/** A job that runs until `finish` or `fail` is called. */
const makeJob = () => {
  const { promise, resolve, reject } = Promise.withResolvers<string>()
  return { run: jest.fn(() => promise), finish: resolve, fail: reject }
}
const tick = () => new Promise(setImmediate)

describe('createQueue', () => {
  it('runs up to the limit, and the next job when one ends', async () => {
    const enqueue = createQueue({ running: 2, waiting: 2 })
    const jobs = [makeJob(), makeJob(), makeJob(), makeJob()]
    const results = jobs.map((job) => enqueue(job.run))
    const started = () => jobs.map((job) => job.run.mock.calls.length)

    await tick()
    expect(started()).toEqual([1, 1, 0, 0])

    jobs[1]?.finish('b')
    await expect(results[1]).resolves.toBe('b')
    expect(started()).toEqual([1, 1, 1, 0])

    jobs[0]?.fail(new Error('a'))
    await expect(results[0]).rejects.toThrow('a')
    expect(started()).toEqual([1, 1, 1, 1])

    jobs[2]?.finish('c')
    jobs[3]?.finish('d')
    await expect(Promise.all(results.slice(2))).resolves.toEqual(['c', 'd'])
  })

  it('refuses a job when all places are taken, and takes jobs again after', async () => {
    const enqueue = createQueue({ running: 1, waiting: 1 })
    const [first, second, refused] = [makeJob(), makeJob(), makeJob()]
    const results = [enqueue(first.run), enqueue(second.run)]

    await expect(enqueue(refused.run)).rejects.toBeInstanceOf(QueueFullError)
    expect(refused.run).not.toHaveBeenCalled()

    first.finish('a')
    second.finish('b')
    await Promise.all(results)
    await expect(enqueue(async () => 'c')).resolves.toBe('c')
  })
})
