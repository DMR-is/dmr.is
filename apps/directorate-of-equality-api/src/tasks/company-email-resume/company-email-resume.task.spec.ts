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

  it('sweeps ended batches after ending the stranded ones, outside the lock', async () => {
    const order: string[] = []
    companyEmailService.endStrandedBatches.mockImplementation(async () => {
      order.push('end')
      return 0
    })
    companyEmailService.sweepEndedBatches.mockImplementation(async () => {
      order.push(insideLock ? 'sweep-inside' : 'sweep')
      return 0
    })

    await task.run()

    expect(order).toEqual(['end', 'sweep'])
  })

  it('still sweeps ended batches when ending stranded ones throws', async () => {
    companyEmailService.endStrandedBatches.mockRejectedValue(new Error('db'))

    await task.run()

    expect(companyEmailService.sweepEndedBatches).toHaveBeenCalled()
  })

  it('ends nothing when the lock run reports it did not run', async () => {
    runWithDistributedLock.mockResolvedValue({ ran: false, reason: 'cooldown' })

    await task.run()

    expect(companyEmailService.endStrandedBatches).not.toHaveBeenCalled()
    expect(companyEmailService.sweepEndedBatches).not.toHaveBeenCalled()
  })

  it.each([
    ['claim', 'claimStaleBatch'],
    ['resume', 'resumeBatch'],
    ['stranded-batch end', 'endStrandedBatches'],
    ['ended-batch sweep', 'sweepEndedBatches'],
  ] as const)(
    'never lets a failed %s out of the cron callback',
    async (_label, method) => {
      companyEmailService[method].mockRejectedValue(new Error('db'))

      await expect(task.run()).resolves.toBeUndefined()
      expect(mockLogger.error).toHaveBeenCalled()
    },
  )
})
