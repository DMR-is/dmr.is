import { createNamespace, destroyNamespace } from 'cls-hooked'

import { CLS_NAMESPACE } from '@dmr.is/constants'
import type { Logger } from '@dmr.is/logging'

import { createAfterCommitRunner } from './run-after-commit'

describe('createAfterCommitRunner', () => {
  const makeLogger = () => {
    const error = jest.fn()
    return { logger: { error } as unknown as Logger, error }
  }

  /** Stands in for the transaction `CLSMiddleware` puts in the CLS namespace. */
  const makeFakeTransaction = () => {
    const hooks: Array<() => Promise<void>> = []
    return {
      transaction: {
        afterCommit: (fn: () => Promise<void>) => hooks.push(fn),
      },
      /** What `Transaction.commit` does once the COMMIT has been sent. */
      commit: async () => {
        for (const hook of hooks) await hook()
      },
      hookCount: () => hooks.length,
    }
  }

  const withAmbientTransaction = async (
    fake: ReturnType<typeof makeFakeTransaction>,
    run: () => Promise<void>,
  ) => {
    const ns = createNamespace(CLS_NAMESPACE)
    try {
      await ns.runPromise(async () => {
        ns.set('transaction', fake.transaction)
        await run()
      })
    } finally {
      destroyNamespace(CLS_NAMESPACE)
    }
  }

  it('runs the work inline and propagates its error without an ambient transaction', async () => {
    const { logger, error } = makeLogger()
    const runAfterCommit = createAfterCommitRunner(logger, 'TestContext')
    const work = jest.fn().mockRejectedValue(new Error('boom'))

    await expect(runAfterCommit('callback', work)).rejects.toThrow('boom')

    expect(work).toHaveBeenCalledTimes(1)
    expect(error).not.toHaveBeenCalled()
  })

  it('defers the work to one after-commit hook and runs it only when the hook fires', async () => {
    const { logger } = makeLogger()
    const runAfterCommit = createAfterCommitRunner(logger, 'TestContext')
    const work = jest.fn().mockResolvedValue(undefined)
    const fake = makeFakeTransaction()

    await withAmbientTransaction(fake, () => runAfterCommit('callback', work))

    // A transaction that never commits (rollback) never fires the hook, so the
    // work stays unrun.
    expect(work).not.toHaveBeenCalled()
    expect(fake.hookCount()).toBe(1)

    await fake.commit()

    expect(work).toHaveBeenCalledTimes(1)
  })

  it('logs a failing deferred callback in the caller context and does not reject the commit', async () => {
    const { logger, error } = makeLogger()
    const runAfterCommit = createAfterCommitRunner(logger, 'TestContext')
    const fake = makeFakeTransaction()

    await withAmbientTransaction(fake, () =>
      runAfterCommit('island.is callback', async () => {
        throw new Error('upstream down')
      }),
    )

    await expect(fake.commit()).resolves.toBeUndefined()

    expect(error).toHaveBeenCalledWith(
      'Post-commit island.is callback failed',
      { context: 'TestContext', message: 'upstream down' },
    )
  })

  it('stringifies a non-Error rejection in the log', async () => {
    const { logger, error } = makeLogger()
    const runAfterCommit = createAfterCommitRunner(logger, 'TestContext')
    const fake = makeFakeTransaction()

    await withAmbientTransaction(fake, () =>
      runAfterCommit('mail', () => Promise.reject('plain string')),
    )
    await fake.commit()

    expect(error).toHaveBeenCalledWith('Post-commit mail failed', {
      context: 'TestContext',
      message: 'plain string',
    })
  })
})
