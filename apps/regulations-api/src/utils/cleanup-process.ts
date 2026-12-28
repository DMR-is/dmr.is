import { spawn } from 'child_process'

import type { cleanupAllEditorOutputs } from '@dmr.is/regulations-tools/cleanupEditorOutput'

import { SECOND } from '@hugsmidjan/qj/time'

type CleanupInput = Parameters<typeof cleanupAllEditorOutputs>[0]
type CleanupOutput = ReturnType<typeof cleanupAllEditorOutputs>

const LIMITS = {
  /** A 600 kB regulation takes about 1.5 seconds on a development machine. */
  time: 15 * SECOND,
  memoryMb: 1024,
}
const MAX_JOBS = 10

// Inline, so the bundle stays a single file and tests can run it from source.
// The package is external to the bundle, so the process loads it by path.
const PROCESS_SOURCE = `
  process.once('message', ({ input, modulePath }) => {
    const reply = {}
    try {
      reply.output = require(modulePath).cleanupAllEditorOutputs(input)
    } catch ({ message, stack }) {
      reply.error = { message, stack }
    }
    process.send(reply, () => process.disconnect())
  })
`

type Reply =
  | { output: CleanupOutput }
  | { error: { message: string; stack: string } }

const runProcess = (input: CleanupInput, limits: typeof LIMITS) =>
  new Promise<CleanupOutput>((resolve, reject) => {
    // A process and not a worker thread, so that it has its own memory limit.
    // The cleanup needs nothing from `env`, NODE_OPTIONS included.
    const child = spawn(
      process.execPath,
      [`--max-old-space-size=${limits.memoryMb}`, '-e', PROCESS_SOURCE],
      { env: {}, stdio: ['ignore', 'ignore', 'ignore', 'ipc'] },
    )
    const timer = setTimeout(() => {
      reject(new Error('Regulation cleanup timed out'))
      child.kill('SIGKILL')
    }, limits.time)

    // The logger includes a `cause` only when it is an `Error`.
    child.once('message', (reply: Reply) =>
      'error' in reply
        ? reject(
            new Error('Regulation cleanup failed', {
              cause: Object.assign(new Error(), reply.error),
            }),
          )
        : resolve(reply.output),
    )
    child.on('error', (error) => {
      clearTimeout(timer)
      reject(new Error('Regulation cleanup could not run', { cause: error }))
    })
    child.once('close', (code, signal) => {
      clearTimeout(timer)
      // Does nothing if the process has already answered.
      reject(
        new Error('Regulation cleanup stopped without a result', {
          cause: new Error(signal ? `Signal ${signal}` : `Exit code ${code}`),
        }),
      )
    })
    // Without a process there may be no channel to send on.
    child.once('spawn', () =>
      child.send({
        input,
        modulePath: require.resolve(
          '@dmr.is/regulations-tools/cleanupEditorOutput',
        ),
      }),
    )
  })

let jobCount = 0
let lastJob: Promise<unknown> = Promise.resolve()

/**
 * Runs `cleanupAllEditorOutputs` in a separate process, one job at a time.
 * Rejects if the cleanup passes a limit or too many jobs are waiting.
 */
export const cleanupInProcess = (
  input: CleanupInput,
  limits: Partial<typeof LIMITS> = {},
): Promise<CleanupOutput> => {
  if (jobCount >= MAX_JOBS) {
    return Promise.reject(new Error('Too many regulation cleanups waiting'))
  }
  jobCount++
  const job = lastJob
    .then(() => runProcess(input, { ...LIMITS, ...limits }))
    .finally(() => {
      jobCount--
    })
  lastJob = job.catch(() => undefined)
  return job
}
