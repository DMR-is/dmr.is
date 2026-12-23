import { Worker } from 'worker_threads'

import type { cleanupAllEditorOutputs } from '@dmr.is/regulations-tools/cleanupEditorOutput'

import { SECOND } from '@hugsmidjan/qj/time'

type CleanupInput = Parameters<typeof cleanupAllEditorOutputs>[0]
type CleanupOutput = ReturnType<typeof cleanupAllEditorOutputs>

/** The largest regulations take 1–3 seconds. */
const TIME_LIMIT = 15 * SECOND
const MEMORY_LIMIT_MB = 512
const MAX_JOBS = 10

// Inline, so the bundle stays a single file and tests can run it from source.
// The package is external to the bundle, so the worker loads it by path.
const WORKER_SOURCE = `
  const { parentPort, workerData } = require('worker_threads')
  const { cleanupAllEditorOutputs } = require(workerData.modulePath)
  parentPort.postMessage(cleanupAllEditorOutputs(workerData.input))
`

const runWorker = (input: CleanupInput, timeLimit: number) =>
  new Promise<CleanupOutput>((resolve, reject) => {
    const worker = new Worker(WORKER_SOURCE, {
      eval: true,
      workerData: {
        input,
        modulePath: require.resolve(
          '@dmr.is/regulations-tools/cleanupEditorOutput',
        ),
      },
      resourceLimits: { maxOldGenerationSizeMb: MEMORY_LIMIT_MB },
    })
    const timer = setTimeout(() => {
      reject(new Error('Regulation cleanup timed out'))
      worker.terminate()
    }, timeLimit)

    worker.once('message', resolve)
    worker.once('error', reject)
    worker.once('exit', () => {
      clearTimeout(timer)
      // Does nothing if the worker has already answered.
      reject(new Error('Regulation cleanup stopped without a result'))
    })
  })

let jobCount = 0
let lastJob: Promise<unknown> = Promise.resolve()

/**
 * Runs `cleanupAllEditorOutputs` outside the main thread, one job at a time.
 * Rejects if the cleanup runs past the time limit or too many jobs are waiting.
 */
export const cleanupInWorker = (
  input: CleanupInput,
  timeLimit = TIME_LIMIT,
): Promise<CleanupOutput> => {
  if (jobCount >= MAX_JOBS) {
    return Promise.reject(new Error('Too many regulation cleanups waiting'))
  }
  jobCount++
  const job = lastJob
    .then(() => runWorker(input, timeLimit))
    .finally(() => {
      jobCount--
    })
  lastJob = job.catch(() => undefined)
  return job
}
