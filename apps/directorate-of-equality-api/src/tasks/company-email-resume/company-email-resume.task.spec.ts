import { ICompanyEmailService } from '@dmr.is/doe-modules/company-email'

import { DOE_TASK_JOB_IDS, DOE_TASK_NAMESPACE } from '../constants'
import { CompanyEmailResumeTask } from './company-email-resume.task'

const mockLogger = {
  debug: jest.fn(),
  info: jest.fn(),
  warn: jest.fn(),
  error: jest.fn(),
}

describe('CompanyEmailResumeTask', () => {
  const companyEmailService = {
    claimStaleBatch: jest.fn(),
    resumeBatch: jest.fn(),
    endStrandedBatches: jest.fn(),
    sweepEndedBatches: jest.fn(),
    settleUnconfirmedRows: jest.fn(),
  }
  const runWithDistributedLock = jest.fn()
  let insideLock: boolean
  let task: CompanyEmailResumeTask

  beforeEach(() => {
    jest.clearAllMocks()
    insideLock = false
    runWithDistributedLock.mockImplementation(
      async (_ns: number, _key: number, fn: () => Promise<void>) => {
        insideLock = true
        await fn()
        insideLock = false
        return { ran: true }
      },
    )
    companyEmailService.claimStaleBatch.mockResolvedValue('a')
    companyEmailService.resumeBatch.mockResolvedValue(undefined)
    companyEmailService.endStrandedBatches.mockResolvedValue(0)
    companyEmailService.sweepEndedBatches.mockResolvedValue(0)
    companyEmailService.settleUnconfirmedRows.mockResolvedValue(0)

    task = new CompanyEmailResumeTask(
      mockLogger as never,
      { runWithDistributedLock } as never,
      companyEmailService as unknown as ICompanyEmailService,
    )
  })

  it('claims inside the lock and resumes the claimed batch after it', async () => {
    const resumedInsideLock: boolean[] = []
    companyEmailService.resumeBatch.mockImplementation(async () => {
      resumedInsideLock.push(insideLock)
    })

    await task.run()

    expect(runWithDistributedLock).toHaveBeenCalledWith(
      DOE_TASK_NAMESPACE,
      DOE_TASK_JOB_IDS.companyEmailResume,
      expect.any(Function),
      expect.anything(),
    )
    expect(companyEmailService.resumeBatch.mock.calls).toEqual([['a']])
    // A batch can run for an hour; the lock's transaction must not span it.
    expect(resumedInsideLock).toEqual([false])
  })

  it('resumes nothing when the lock run reports it did not run', async () => {
    // Even if a claim was made: only a run that holds the lock may resume.
    runWithDistributedLock.mockImplementation(
      async (_ns: number, _key: number, fn: () => Promise<void>) => {
        await fn()
        return { ran: false, reason: 'cooldown' }
      },
    )

    await task.run()

    expect(companyEmailService.resumeBatch).not.toHaveBeenCalled()
  })

  it('resumes nothing when no batch is stale', async () => {
    companyEmailService.claimStaleBatch.mockResolvedValue(null)

    await task.run()

    expect(companyEmailService.resumeBatch).not.toHaveBeenCalled()
  })

  it('ends stranded batches on every run that holds the lock, outside it', async () => {
    const endedInsideLock: boolean[] = []
    companyEmailService.endStrandedBatches.mockImplementation(async () => {
      endedInsideLock.push(insideLock)
      return 1
    })
    companyEmailService.claimStaleBatch.mockResolvedValue(null)

    await task.run()

    expect(endedInsideLock).toEqual([false])
  })

  it('still resumes the claimed batch when ending stranded batches throws', async () => {
    companyEmailService.endStrandedBatches.mockRejectedValue(new Error('db'))

    await task.run()

    expect(companyEmailService.resumeBatch).toHaveBeenCalledWith('a')
  })

  it('ends, sweeps and settles in that order, outside the lock, before the resume', async () => {
    const order: string[] = []
    const step = (name: string) => async () => {
      order.push(insideLock ? `${name}-inside` : name)
      return 0
    }
    companyEmailService.endStrandedBatches.mockImplementation(step('end'))
    companyEmailService.sweepEndedBatches.mockImplementation(step('sweep'))
    companyEmailService.settleUnconfirmedRows.mockImplementation(step('settle'))
    companyEmailService.resumeBatch.mockImplementation(step('resume'))

    await task.run()

    expect(order).toEqual(['end', 'sweep', 'settle', 'resume'])
  })

  it('sweeps and settles on a run that claims no batch', async () => {
    companyEmailService.claimStaleBatch.mockResolvedValue(null)

    await task.run()

    expect(companyEmailService.sweepEndedBatches).toHaveBeenCalledTimes(1)
    expect(companyEmailService.settleUnconfirmedRows).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['ending stranded batches', 'endStrandedBatches'],
    ['the ended-batch sweep', 'sweepEndedBatches'],
    ['settling cut-off rows', 'settleUnconfirmedRows'],
  ] as const)(
    'runs every other step when %s throws',
    async (_label, failing) => {
      companyEmailService[failing].mockRejectedValue(new Error('db'))

      await task.run()

      for (const method of [
        'endStrandedBatches',
        'sweepEndedBatches',
        'settleUnconfirmedRows',
      ] as const) {
        expect(companyEmailService[method]).toHaveBeenCalledTimes(1)
      }
      expect(companyEmailService.resumeBatch).toHaveBeenCalledWith('a')
    },
  )

  it('ends nothing when the lock run reports it did not run', async () => {
    runWithDistributedLock.mockResolvedValue({ ran: false, reason: 'cooldown' })

    await task.run()

    expect(companyEmailService.endStrandedBatches).not.toHaveBeenCalled()
    expect(companyEmailService.sweepEndedBatches).not.toHaveBeenCalled()
    expect(companyEmailService.settleUnconfirmedRows).not.toHaveBeenCalled()
  })

  it.each([
    ['claim', 'claimStaleBatch'],
    ['resume', 'resumeBatch'],
    ['stranded-batch end', 'endStrandedBatches'],
    ['ended-batch sweep', 'sweepEndedBatches'],
    ['cut-off settle', 'settleUnconfirmedRows'],
  ] as const)(
    'never lets a failed %s out of the cron callback',
    async (_label, method) => {
      companyEmailService[method].mockRejectedValue(new Error('db'))

      await expect(task.run()).resolves.toBeUndefined()
      expect(mockLogger.error).toHaveBeenCalled()
    },
  )
})
