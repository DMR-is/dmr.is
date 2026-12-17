import { isCompanyKennitala } from 'kennitala'
import { UniqueConstraintError } from 'sequelize'
import { Sequelize } from 'sequelize-typescript'

import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common'
import { InjectConnection, InjectModel } from '@nestjs/sequelize'

import { Logger, LOGGER_PROVIDER } from '@dmr.is/logging'

import { IDoeMailService } from '../mail/doe-mail.service.interface'
import { looksLikeOneAddress } from '../mail/recipient'
import { UserModel } from '../user/models/user.model'
import { PartnerClientApplicationDto } from './dto/partner-client-application.dto'
import {
  afterRequestCommit,
  inRequestTransaction,
  requestTransaction,
} from './lib/in-request-transaction'
import { lockPartnerNationalId } from './lib/lock-partner-national-id'
import { PartnerClientModel } from './models/partner-client.model'
import { PartnerClientApplicationStatusEnum } from './models/partner-client-application.enums'
import { PartnerClientApplicationModel } from './models/partner-client-application.model'
import { partnerClientMessages } from './partner-client.messages'
import { IPartnerClientService } from './partner-client.service.interface'
import {
  ApprovePartnerClientApplicationInput,
  IPartnerClientApplicationService,
  RejectPartnerClientApplicationInput,
  SubmitPartnerClientApplicationInput,
} from './partner-client-application.service.interface'

/**
 * What one request decided, kept so the decision email goes out only for the
 * decision that request stored.
 */
type DecisionStamp = {
  status:
    | PartnerClientApplicationStatusEnum.APPROVED
    | PartnerClientApplicationStatusEnum.REJECTED
  decidedAt: Date
  decidedByUserId: string
}

const LOGGING_CONTEXT = 'PartnerClientApplicationService'

/**
 * Applications to become a partner client, and the admin decision on each.
 *
 * Approval goes through `IPartnerClientService.create`, so a firm approved from
 * an application meets exactly the rules of one an admin creates directly:
 * kennitala check, every scope, one live client per kennitala.
 *
 * The rows are the audit. A decision is written once and never overwritten,
 * which is why both decisions refuse anything no longer PENDING instead of
 * being idempotent: a second write would replace who decided and when.
 */
@Injectable()
export class PartnerClientApplicationService
  implements IPartnerClientApplicationService
{
  constructor(
    @Inject(LOGGER_PROVIDER) private readonly logger: Logger,
    @InjectConnection() private readonly sequelize: Sequelize,
    @InjectModel(PartnerClientApplicationModel)
    private readonly applicationModel: typeof PartnerClientApplicationModel,
    @InjectModel(PartnerClientModel)
    private readonly partnerClientModel: typeof PartnerClientModel,
    @InjectModel(UserModel)
    private readonly userModel: typeof UserModel,
    @Inject(IPartnerClientService)
    private readonly partnerClientService: IPartnerClientService,
    @Inject(IDoeMailService) private readonly mailService: IDoeMailService,
  ) {}

  async submit(
    input: SubmitPartnerClientApplicationInput,
  ): Promise<PartnerClientApplicationDto> {
    // A provider is a legal entity. A person signed in as themselves has a
    // personal kennitala and is refused before anything is written.
    if (!isCompanyKennitala(input.nationalId)) {
      throw new BadRequestException(partnerClientMessages.notACompany())
    }

    const payrollSystemName = input.payrollSystemName.trim()

    if (!payrollSystemName) {
      throw new BadRequestException(
        partnerClientMessages.blankPayrollSystemName(),
      )
    }

    // The DTO checks @IsEmail; one address is checked again here because
    // nodemailer splits on commas and this is mailed to later.
    const contactEmail = input.contactEmail?.trim() || null

    if (contactEmail && !looksLikeOneAddress(contactEmail)) {
      throw new BadRequestException(partnerClientMessages.invalidContactEmail())
    }

    const name = input.name?.trim()

    if (!name) {
      throw new BadRequestException(
        partnerClientMessages.applicantNameMissing(),
      )
    }

    // Both checks and the insert under one per-kennitala lock, shared with
    // approval and direct creation: otherwise an approval committing between
    // the two reads leaves a pending application beside a live firm.
    const created = await inRequestTransaction(
      this.sequelize,
      async (transaction) => {
        await lockPartnerNationalId(
          this.sequelize,
          input.nationalId,
          transaction,
        )

        const liveClient = await this.partnerClientModel.findOne({
          where: { nationalId: input.nationalId, revokedAt: null },
          transaction,
        })

        if (liveClient) {
          throw new ConflictException(partnerClientMessages.alreadyAProvider())
        }

        const pending = await this.applicationModel.findOne({
          where: {
            nationalId: input.nationalId,
            status: PartnerClientApplicationStatusEnum.PENDING,
          },
          transaction,
        })

        if (pending) {
          throw new ConflictException(
            partnerClientMessages.applicationPending(),
          )
        }

        try {
          return await this.applicationModel.create(
            {
              nationalId: input.nationalId,
              name,
              payrollSystemName,
              submittedByNationalId: input.submittedByNationalId,
              submittedByName: input.submittedByName ?? null,
              contactEmail,
            },
            { transaction },
          )
        } catch (error) {
          // Belt and braces behind the lock: the partial unique index on
          // pending applications is still what the database enforces.
          if (error instanceof UniqueConstraintError) {
            throw new ConflictException(
              partnerClientMessages.applicationPending(),
            )
          }

          throw error
        }
      },
    )

    this.logger.info(`Partner client application ${created.id} submitted`, {
      context: LOGGING_CONTEXT,
      applicationId: created.id,
    })

    return created.fromModel()
  }

  async listOwn(nationalId: string): Promise<PartnerClientApplicationDto[]> {
    const applications = await this.applicationModel.findAll({
      where: { nationalId },
      order: [['created_at', 'DESC']],
    })

    return applications.map((application) => application.fromModel())
  }

  async list(): Promise<PartnerClientApplicationDto[]> {
    const applications = await this.applicationModel.findAll({
      order: [['created_at', 'DESC']],
    })

    // Reviewer names in one lookup rather than an association, as the
    // delegation list does for company names. No `isActive` filter: a
    // reviewer deactivated since still decided what they decided.
    const reviewerIds = [
      ...new Set(
        applications.flatMap((a) =>
          a.decidedByUserId ? [a.decidedByUserId] : [],
        ),
      ),
    ]
    const reviewers = reviewerIds.length
      ? await this.userModel.findAll({
          where: { id: reviewerIds },
          attributes: ['id', 'firstName', 'lastName'],
        })
      : []
    const nameById = new Map(
      reviewers.map((u) => [u.id, `${u.firstName} ${u.lastName}`.trim()]),
    )

    return applications.map((application) =>
      application.fromModel(
        application.decidedByUserId
          ? (nameById.get(application.decidedByUserId) ?? null)
          : null,
      ),
    )
  }

  async approve(
    input: ApprovePartnerClientApplicationInput,
  ): Promise<PartnerClientApplicationDto> {
    const approved = await inRequestTransaction(
      this.sequelize,
      async (transaction) => {
        // The kennitala first, to take the same per-kennitala lock submission
        // and direct creation take, before anything is decided.
        const found = await this.applicationModel.findByPk(input.id, {
          attributes: ['id', 'nationalId'],
          transaction,
        })

        if (!found) {
          throw new NotFoundException(
            partnerClientMessages.applicationNotFound(),
          )
        }

        await lockPartnerNationalId(
          this.sequelize,
          found.nationalId,
          transaction,
        )

        // Then the row itself, locked: two admins approving at once serialise
        // here, and the second reads APPROVED and is refused.
        const application = await this.applicationModel.findByPk(input.id, {
          transaction,
          lock: transaction.LOCK.UPDATE,
        })

        if (!application) {
          throw new NotFoundException(
            partnerClientMessages.applicationNotFound(),
          )
        }

        if (application.status !== PartnerClientApplicationStatusEnum.PENDING) {
          throw new ConflictException(
            partnerClientMessages.applicationAlreadyDecided(),
          )
        }

        const client = await this.partnerClientService.create({
          nationalId: application.nationalId,
          name: application.name,
          payrollSystemName: application.payrollSystemName,
          actorUserId: input.actorUserId,
          transaction,
          fromApplicationId: application.id,
        })

        const decision: DecisionStamp = {
          status: PartnerClientApplicationStatusEnum.APPROVED,
          decidedAt: new Date(),
          decidedByUserId: input.actorUserId,
        }

        await application.update(
          { ...decision, partnerClientId: client.id },
          { transaction },
        )

        afterRequestCommit(transaction, () =>
          this.notifyDecision(application.id, decision),
        )

        return application
      },
    )

    this.logger.info(`Partner client application ${approved.id} approved`, {
      context: LOGGING_CONTEXT,
      applicationId: approved.id,
      partnerClientId: approved.partnerClientId,
      actorUserId: input.actorUserId,
    })

    return approved.fromModel()
  }

  async reject(
    input: RejectPartnerClientApplicationInput,
  ): Promise<PartnerClientApplicationDto> {
    const reason = input.reason?.trim() || null

    // Conditional on still being pending, not on an earlier read: two admins
    // deciding at once both read PENDING, and an unconditional UPDATE would
    // let the second overwrite the first's decision.
    const decision: DecisionStamp = {
      status: PartnerClientApplicationStatusEnum.REJECTED,
      decidedAt: new Date(),
      decidedByUserId: input.actorUserId,
    }
    const [stamped] = await this.applicationModel.update(
      { ...decision, rejectionReason: reason },
      {
        where: {
          id: input.id,
          status: PartnerClientApplicationStatusEnum.PENDING,
        },
      },
    )

    const application = await this.applicationModel.findByPk(input.id)

    if (!application) {
      throw new NotFoundException(partnerClientMessages.applicationNotFound())
    }

    if (stamped === 0) {
      throw new ConflictException(
        partnerClientMessages.applicationAlreadyDecided(),
      )
    }

    afterRequestCommit(requestTransaction(), () =>
      this.notifyDecision(application.id, decision),
    )

    this.logger.info(`Partner client application ${application.id} rejected`, {
      context: LOGGING_CONTEXT,
      applicationId: application.id,
      actorUserId: input.actorUserId,
    })

    return application.fromModel()
  }

  /**
   * Emails the decision to the address the applicant gave, if any. Called
   * after the decision commits; never throws and does not hold up the request,
   * since the decision stands whether or not the mail goes out.
   */
  private notifyDecision(applicationId: string, decision: DecisionStamp): void {
    this.sendDecision(applicationId, decision).catch((error: unknown) => {
      this.logDecisionMailFailure(
        applicationId,
        error instanceof Error ? error.message : String(error),
      )
    })
  }

  // Never retried: the applicant also sees the decision on My Pages.
  private logDecisionMailFailure(applicationId: string, error: string): void {
    this.logger.error('Could not email partner client application decision', {
      context: LOGGING_CONTEXT,
      applicationId,
      error,
    })
  }

  private async sendDecision(
    applicationId: string,
    decision: DecisionStamp,
  ): Promise<void> {
    // Read back outside any transaction: the hook also runs when the COMMIT
    // failed, and only this request's own stored decision may be announced.
    // Matching on status alone is not enough: if this COMMIT failed and
    // another admin's decision committed before the read-back, both hooks
    // would see that decision and the applicant would get it twice.
    const application = await this.applicationModel.findByPk(applicationId, {
      transaction: null,
    })

    if (
      !application?.contactEmail ||
      application.status !== decision.status ||
      application.decidedByUserId !== decision.decidedByUserId ||
      application.decidedAt?.getTime() !== decision.decidedAt.getTime()
    ) {
      return
    }

    const sent = await this.mailService.sendPartnerClientApplicationDecision(
      application.contactEmail,
      application.status === PartnerClientApplicationStatusEnum.APPROVED
        ? { decision: 'APPROVED', organisationName: application.name }
        : {
            decision: 'REJECTED',
            organisationName: application.name,
            rejectionReason: application.rejectionReason,
          },
    )

    // The mail service resolves a failure rather than throwing it.
    if (!sent.ok) {
      this.logDecisionMailFailure(applicationId, sent.error)
    }
  }
}
