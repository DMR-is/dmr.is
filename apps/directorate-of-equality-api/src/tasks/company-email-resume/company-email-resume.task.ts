import { Inject, Injectable } from '@nestjs/common'
import { Cron } from '@nestjs/schedule'

import {
  COMPANY_EMAIL_RESUME_CRON,
  ICompanyEmailService,
} from '@dmr.is/doe-modules/company-email'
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
 * One batch per run: a claim holds for the stale window only, so a batch
 * claimed and left waiting behind another's resume would go stale and be
 * claimed again. `@Cron` does not await `run`, so the next tick can take the
 * next batch while this one is still sending.
 *
 * Every five minutes, in every environment and behind no flag: what it resumes
 * was already queued by a person. Only batches from the last 24 hours, so a
 * batch stranded before this task existed is not sent late on its own. An
 * older stranded batch is ended instead (`endStrandedBatches`): FAILED, with
 * a "Reyna aftur" per company it never reached.
 *
 * Each run also settles what an ended batch left behind: PENDING rows its
 * own end sweep missed (`sweepEndedBatches`), and rows whose send was cut
 * off and may have gone out (`settleUnconfirmedRows`), recorded unconfirmed.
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

  // Shared with the service, which sizes its deferral headroom on it.
  @Cron(COMPANY_EMAIL_RESUME_CRON, {
    timeZone: 'Atlantic/Reykjavik',
    name: 'company-email-resume-task',
  })
  /**
   * ⚠️ Everything is caught here: `@Cron` does not await this callback, and a
   * rejection exits the container. See `NoticeOutboxTask.run`.
   */
  async run(): Promise<void> {
    // A holder, not a `let`: assigned inside the lock's callback.
    const claim: { id: string | null } = { id: null }

    try {
      const { ran, reason } =
        await this.advisoryLockService.runWithDistributedLock(
          DOE_TASK_NAMESPACE,
          DOE_TASK_JOB_IDS.companyEmailResume,
          async () => {
            claim.id = await this.companyEmailService.claimStaleBatch()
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
    } catch (error) {
      this.logger.error('Company email resume task could not claim a batch', {
        context: LOGGING_CONTEXT,
        errorMessage: error instanceof Error ? error.message : String(error),
      })
      return
    }

    // Outside the lock: each end is conditional on the heartbeat it read.
    try {
      await this.companyEmailService.endStrandedBatches()
    } catch (error) {
      this.logger.error(
        'Company email resume task could not end stranded batches',
        {
          context: LOGGING_CONTEXT,
          errorMessage: error instanceof Error ? error.message : String(error),
        },
      )
    }

    // Also outside the lock: each row's write is conditional on it still
    // being the batch run's PENDING row. It looks only at batches that ended
    // at least one tick ago, so not at the ones just ended above.
    try {
      await this.companyEmailService.sweepEndedBatches()
    } catch (error) {
      this.logger.error(
        'Company email resume task could not sweep ended batches',
        {
          context: LOGGING_CONTEXT,
          errorMessage: error instanceof Error ? error.message : String(error),
        },
      )
    }

    // Also outside the lock: each write is conditional on the row's marker.
    try {
      await this.companyEmailService.settleUnconfirmedRows()
    } catch (error) {
      this.logger.error(
        'Company email resume task could not settle cut-off rows',
        {
          context: LOGGING_CONTEXT,
          errorMessage: error instanceof Error ? error.message : String(error),
        },
      )
    }

    if (!claim.id) return

    try {
      await this.companyEmailService.resumeBatch(claim.id)
    } catch (error) {
      // Left claimed: the batch goes stale again and a later run retries it,
      // until it is older than the resume window.
      this.logger.error('Company email resume task could not resume a batch', {
        context: LOGGING_CONTEXT,
        companyEmailId: claim.id,
        errorMessage: error instanceof Error ? error.message : String(error),
      })
    }
  }
}
