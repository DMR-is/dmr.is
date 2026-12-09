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
    claimStaleBatches: jest.fn(),
    resumeBatch: jest.fn(),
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
    companyEmailService.claimStaleBatches.mockResolvedValue(['a', 'b'])
    companyEmailService.resumeBatch.mockResolvedValue(undefined)

    task = new CompanyEmailResumeTask(
      mockLogger as never,
      { runWithDistributedLock } as never,
      companyEmailService as unknown as ICompanyEmailService,
    )
  })

  it('claims inside the lock and sends each claimed batch after it', async () => {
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
    expect(companyEmailService.resumeBatch.mock.calls).toEqual([['a'], ['b']])
    // A batch can run for an hour; the lock's transaction must not span it.
    expect(resumedInsideLock).toEqual([false, false])
  })

  it('resumes nothing when another container holds the lock', async () => {
    runWithDistributedLock.mockResolvedValue({ ran: false, reason: 'locked' })

    await task.run()

    expect(companyEmailService.resumeBatch).not.toHaveBeenCalled()
  })

  it('never lets a failure out of the cron callback', async () => {
    companyEmailService.claimStaleBatches.mockRejectedValue(new Error('db'))

    await expect(task.run()).resolves.toBeUndefined()
    expect(mockLogger.error).toHaveBeenCalled()
  })
})
