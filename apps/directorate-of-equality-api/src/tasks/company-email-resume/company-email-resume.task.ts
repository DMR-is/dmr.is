import { Inject, Injectable } from '@nestjs/common'
import { Cron, CronExpression } from '@nestjs/schedule'

import { ICompanyEmailService } from '@dmr.is/doe-modules/company-email'
import { Logger, LOGGER_PROVIDER } from '@dmr.is/logging'
import { AdvisoryLockService } from '@dmr.is/shared-modules'

import {
  COMPANY_EMAIL_RESUME_LOGGING_CONTEXT,
  DOE_TASK_JOB_IDS,
  DOE_TASK_NAMESPACE,
} from '../constants'

const LOGGING_CONTEXT = COMPANY_EMAIL_RESUME_LOGGING_CONTEXT

/**
 * Finishes company-register messages whose process went away mid-send.
 *
 * A batch is sent by the request that queued it, after its commit, in that
 * process. A deploy or a crash part-way through a recall used to leave its
 * rows PENDING for good, and the only remedy, a new batch, has new delivery
 * keys, so One would file a second letter for every company already reached.
 * This picks such a batch up under its own keys instead.
 *
 * Claims inside the advisory lock, sends outside it: the lock holds a
 * transaction, and a batch can run for an hour. The claim itself is
 * conditional, so two containers never take the same batch.
 *
 * Every five minutes, in every environment and behind no flag: what it resumes
 * was already queued by a person.
 */
@Injectable()
export class CompanyEmailResumeTask {
  constructor(
    @Inject(LOGGER_PROVIDER) private readonly logger: Logger,
    @Inject(AdvisoryLockService)
    private readonly advisoryLockService: AdvisoryLockService,
    @Inject(ICompanyEmailService)
    private readonly companyEmailService: ICompanyEmailService,
  ) {}

  @Cron(CronExpression.EVERY_5_MINUTES, {
    timeZone: 'Atlantic/Reykjavik',
    name: 'company-email-resume-task',
  })
  /**
   * ⚠️ Everything is caught here: `@Cron` does not await this callback, and a
   * rejection exits the container. See `NoticeOutboxTask.run`.
   */
  async run(): Promise<void> {
    try {
      let claimed: string[] = []

      const { ran, reason } =
        await this.advisoryLockService.runWithDistributedLock(
          DOE_TASK_NAMESPACE,
          DOE_TASK_JOB_IDS.companyEmailResume,
          async () => {
            claimed = await this.companyEmailService.claimStaleBatches()
          },
          {
            cooldownMs: 60 * 1000,
            containerId: 'company-email-resume',
          },
        )

      if (!ran) {
        this.logger.debug(`Skipped company email resume task: ${reason}`, {
          context: LOGGING_CONTEXT,
        })
        return
      }

      for (const companyEmailId of claimed) {
        await this.companyEmailService.resumeBatch(companyEmailId)
      }
    } catch (error) {
      this.logger.error('Company email resume task failed', {
        context: LOGGING_CONTEXT,
        errorMessage: error instanceof Error ? error.message : String(error),
      })
    }
  }
}
