import { Inject, Injectable } from '@nestjs/common'
import { InjectModel } from '@nestjs/sequelize'

import { Logger, LOGGER_PROVIDER } from '@dmr.is/logging'

import { CompanyEventDto } from '../company/dto/company-event.dto'
import {
  CompanySectorEnum,
  CompanyStatusEnum,
} from '../company/models/company.enums'
import { CompanyModel } from '../company/models/company.model'
import {
  CompanyCustomEmailEventType,
  CompanyDeadlineReminderEventType,
  CompanyDueDateChangedEventType,
  CompanyEventModel,
  CompanyEventTypeEnum,
  CompanyReminderTierEnum,
} from '../company/models/company-event.model'
import { CompanyReportModel } from '../company/models/company-report.model'
import { NoticeOutboxChannelEnum } from '../notice-outbox/models/notice-outbox.enums'
import { ReportModel } from '../report/models/report.model'
import { UserModel } from '../user/models/user.model'
import {
  ICompanyEventService,
  ReportSendEvent,
} from './company-event.service.interface'

const LOGGING_CONTEXT = 'CompanyEventService'

@Injectable()
export class CompanyEventService implements ICompanyEventService {
  constructor(
    @Inject(LOGGER_PROVIDER) private readonly logger: Logger,
    @InjectModel(CompanyEventModel)
    private readonly companyEventModel: typeof CompanyEventModel,
    @InjectModel(CompanyReportModel)
    private readonly companyReportModel: typeof CompanyReportModel,
    @InjectModel(CompanyModel)
    private readonly companyModel: typeof CompanyModel,
    @InjectModel(ReportModel)
    private readonly reportModel: typeof ReportModel,
  ) {}

  async emitCreated(
    companyId: string,
    status: CompanyStatusEnum,
    actorUserId?: string | null,
  ): Promise<void> {
    this.logger.info(`Emitting CREATED event for company ${companyId}`, {
      context: LOGGING_CONTEXT,
      companyId,
    })

    await this.companyEventModel.create({
      companyId,
      eventType: CompanyEventTypeEnum.CREATED,
      actorUserId: actorUserId ?? null,
      status,
    })
  }

  async emitStatusChanged(
    companyId: string,
    fromStatus: CompanyStatusEnum,
    toStatus: CompanyStatusEnum,
    actorUserId?: string | null,
    reason?: string | null,
  ): Promise<void> {
    this.logger.info(
      `Emitting STATUS_CHANGED event for company ${companyId}: ${fromStatus} → ${toStatus}`,
      { context: LOGGING_CONTEXT, companyId, fromStatus, toStatus },
    )

    await this.companyEventModel.create({
      companyId,
      eventType: CompanyEventTypeEnum.STATUS_CHANGED,
      actorUserId: actorUserId ?? null,
      status: toStatus,
      fromStatus,
      toStatus,
      reason: reason ?? null,
    })
  }

  async emitFinesStarted(
    companyId: string,
    status: CompanyStatusEnum,
    actorUserId?: string | null,
    reason?: string | null,
  ): Promise<void> {
    this.logger.info(`Emitting FINES_STARTED event for company ${companyId}`, {
      context: LOGGING_CONTEXT,
      companyId,
    })

    await this.companyEventModel.create({
      companyId,
      eventType: CompanyEventTypeEnum.FINES_STARTED,
      actorUserId: actorUserId ?? null,
      status,
      reason: reason ?? null,
    })
  }

  async emitFinesStopped(
    companyId: string,
    status: CompanyStatusEnum,
    actorUserId?: string | null,
    reason?: string | null,
  ): Promise<void> {
    this.logger.info(`Emitting FINES_STOPPED event for company ${companyId}`, {
      context: LOGGING_CONTEXT,
      companyId,
    })

    await this.companyEventModel.create({
      companyId,
      eventType: CompanyEventTypeEnum.FINES_STOPPED,
      actorUserId: actorUserId ?? null,
      status,
      reason: reason ?? null,
    })
  }

  async emitQuarantined(
    companyId: string,
    status: CompanyStatusEnum,
    actorUserId?: string | null,
    reason?: string | null,
  ): Promise<void> {
    this.logger.info(`Emitting QUARANTINED event for company ${companyId}`, {
      context: LOGGING_CONTEXT,
      companyId,
    })

    await this.companyEventModel.create({
      companyId,
      eventType: CompanyEventTypeEnum.QUARANTINED,
      actorUserId: actorUserId ?? null,
      status,
      reason: reason ?? null,
    })
  }

  async emitUnquarantined(
    companyId: string,
    status: CompanyStatusEnum,
    actorUserId?: string | null,
    reason?: string | null,
  ): Promise<void> {
    this.logger.info(`Emitting UNQUARANTINED event for company ${companyId}`, {
      context: LOGGING_CONTEXT,
      companyId,
    })

    await this.companyEventModel.create({
      companyId,
      eventType: CompanyEventTypeEnum.UNQUARANTINED,
      actorUserId: actorUserId ?? null,
      status,
      reason: reason ?? null,
    })
  }

  async emitDueDateChanged(
    companyId: string,
    status: CompanyStatusEnum,
    eventType: CompanyDueDateChangedEventType,
    fromDueAt: Date | null,
    toDueAt: Date,
    actorUserId: string,
    reason?: string | null,
  ): Promise<void> {
    this.logger.info(
      `Emitting ${eventType} event for company ${companyId}: ${
        fromDueAt?.toISOString() ?? '∅'
      } → ${toDueAt.toISOString()}`,
      { context: LOGGING_CONTEXT, companyId, eventType },
    )

    await this.companyEventModel.create({
      companyId,
      eventType,
      actorUserId,
      status,
      fromDueAt,
      toDueAt,
      reason: reason ?? null,
    })
  }

  async emitSectorChanged(
    companyId: string,
    status: CompanyStatusEnum,
    fromSector: CompanySectorEnum,
    toSector: CompanySectorEnum,
    actorUserId: string,
  ): Promise<void> {
    this.logger.info(
      `Emitting SECTOR_CHANGED event for company ${companyId}: ${fromSector} → ${toSector}`,
      {
        context: LOGGING_CONTEXT,
        companyId,
        eventType: CompanyEventTypeEnum.SECTOR_CHANGED,
      },
    )

    await this.companyEventModel.create({
      companyId,
      eventType: CompanyEventTypeEnum.SECTOR_CHANGED,
      actorUserId,
      status,
      fromSector,
      toSector,
    })
  }

  async emitApiKeyIssued(
    companyId: string,
    status: CompanyStatusEnum,
    keyId: string,
    actorUserId?: string | null,
  ): Promise<void> {
    this.logger.info(
      `Emitting API_KEY_ISSUED event for company ${companyId} (key ${keyId})`,
      { context: LOGGING_CONTEXT, companyId, keyId },
    )

    await this.companyEventModel.create({
      companyId,
      eventType: CompanyEventTypeEnum.API_KEY_ISSUED,
      actorUserId: actorUserId ?? null,
      status,
      reason: keyId,
    })
  }

  async emitPartnerDelegationGranted(
    companyId: string,
    status: CompanyStatusEnum,
    firm: string,
  ): Promise<void> {
    this.logger.info(
      `Emitting PARTNER_DELEGATION_GRANTED event for company ${companyId}`,
      { context: LOGGING_CONTEXT, companyId },
    )

    await this.companyEventModel.create({
      companyId,
      eventType: CompanyEventTypeEnum.PARTNER_DELEGATION_GRANTED,
      actorUserId: null,
      status,
      reason: firm,
    })
  }

  async emitPartnerDelegationRevoked(
    companyId: string,
    status: CompanyStatusEnum,
    firm: string,
    actorUserId?: string | null,
  ): Promise<void> {
    this.logger.info(
      `Emitting PARTNER_DELEGATION_REVOKED event for company ${companyId}`,
      { context: LOGGING_CONTEXT, companyId },
    )

    await this.companyEventModel.create({
      companyId,
      eventType: CompanyEventTypeEnum.PARTNER_DELEGATION_REVOKED,
      actorUserId: actorUserId ?? null,
      status,
      reason: firm,
    })
  }

  async emitApiKeyRevoked(
    companyId: string,
    status: CompanyStatusEnum,
    keyId: string,
    actorUserId?: string | null,
    reason?: string | null,
  ): Promise<void> {
    this.logger.info(
      `Emitting API_KEY_REVOKED event for company ${companyId} (key ${keyId})`,
      { context: LOGGING_CONTEXT, companyId, keyId },
    )

    await this.companyEventModel.create({
      companyId,
      eventType: CompanyEventTypeEnum.API_KEY_REVOKED,
      actorUserId: actorUserId ?? null,
      status,
      reason: reason ? `${keyId} — ${reason}` : keyId,
    })
  }

  async emitCustomEmailOutcome(
    companyId: string,
    status: CompanyStatusEnum,
    eventType: CompanyCustomEmailEventType,
    companyEmailId: string,
    subject: string,
    channel: NoticeOutboxChannelEnum | null,
    actorUserId?: string | null,
    detail?: string | null,
  ): Promise<void> {
    /*
     * `debug`, not `info`, unlike every other emit here. Those fire once per
     * admin action; this one fires once per company in a batch that can span the
     * whole register, and at `info` a single send would put ~1 700 lines through
     * the log pipeline saying nothing the batch summary does not.
     */
    this.logger.debug(
      `Emitting ${eventType} event for company ${companyId} (email ${companyEmailId})`,
      { context: LOGGING_CONTEXT, companyId, eventType, companyEmailId },
    )

    await this.companyEventModel.create(
      {
        companyId,
        eventType,
        actorUserId: actorUserId ?? null,
        status,
        reason: detail ? `${subject} — ${detail}` : subject,
        companyEmailId,
        channel,
      },
      // Autocommitted, like `emitReportSend` and the reminder emits. The
      // batch runs after its request committed, with no CLS transaction; the
      // reconcile runs inside one, which must neither be poisoned by a failed
      // insert nor discard the entry for a recipient already committed.
      { transaction: null },
    )
  }

  async emitReportSend(event: ReportSendEvent): Promise<void> {
    const { reportId, eventType } = event

    try {
      // The filing company: the one the report's letters are addressed to.
      // A group report's subsidiaries (parentCompanyId set) are not written
      // to; nothing is sent to them.
      const filing = await this.companyReportModel.findOne({
        where: { reportId, parentCompanyId: null },
        attributes: ['companyId'],
        transaction: null,
      })
      if (!filing) {
        this.logger.warn(
          `No filing company for report ${reportId} — ${eventType} not recorded`,
          { context: LOGGING_CONTEXT, reportId, eventType },
        )
        return
      }

      const company = await this.companyModel.findByPk(filing.companyId, {
        attributes: ['id', 'status'],
        transaction: null,
      })
      if (!company) {
        this.logger.warn(
          `Company ${filing.companyId} for report ${reportId} not found — ${eventType} not recorded`,
          { context: LOGGING_CONTEXT, reportId, eventType },
        )
        return
      }

      this.logger.info(
        `Emitting ${eventType} event for company ${company.id} (report ${reportId})`,
        {
          context: LOGGING_CONTEXT,
          companyId: company.id,
          reportId,
          eventType,
          noticeKind: event.noticeKind ?? null,
          channel: event.channel ?? null,
        },
      )

      // Autocommitted, outside any caller transaction: the send it records
      // has happened, or definitively not, whatever the caller does next.
      // The notice dispatcher holds an advisory-lock transaction for its whole
      // run, and a comment request commits only after its response.
      await this.companyEventModel.create(
        {
          companyId: company.id,
          eventType,
          actorUserId: event.actorUserId ?? null,
          status: company.status,
          reason: event.reason ?? null,
          reportId,
          noticeKind: event.noticeKind ?? null,
          channel: event.channel ?? null,
        },
        { transaction: null },
      )
    } catch (error) {
      // The timeline entry is a record of a send, not part of it: losing one
      // must never fail or retry the send it describes.
      this.logger.error(
        `Could not record ${eventType} for report ${reportId}`,
        {
          context: LOGGING_CONTEXT,
          reportId,
          eventType,
          errorMessage: error instanceof Error ? error.message : String(error),
        },
      )
    }
  }

  async getByCompanyId(companyId: string): Promise<CompanyEventDto[]> {
    const events = await this.companyEventModel.findAll({
      where: { companyId },
      include: [{ model: UserModel, as: 'actor', required: false }],
      order: [['createdAt', 'ASC']],
    })

    // The report type is what makes a notice entry say which report it was
    // about: a company files both kinds, and each gets the same three
    // notices. One lookup for the whole timeline rather than a join, since
    // `company_event` deliberately has no association to `report`.
    const reportIds = [
      ...new Set(events.flatMap((e) => (e.reportId ? [e.reportId] : []))),
    ]
    const reports = reportIds.length
      ? await this.reportModel.findAll({
          where: { id: reportIds },
          attributes: ['id', 'type'],
        })
      : []
    const typeById = new Map(reports.map((r) => [r.id, r.type]))

    return events.map((event) =>
      event.fromModel(
        event.reportId ? (typeById.get(event.reportId) ?? null) : null,
      ),
    )
  }

  async hasDeadlineReminderEvent(
    companyId: string,
    eventType: CompanyDeadlineReminderEventType,
    tier: CompanyReminderTierEnum,
    dueDateIso: string,
  ): Promise<boolean> {
    const existing = await this.companyEventModel.findOne({
      where: { companyId, eventType, reminderTier: tier, reason: dueDateIso },
      attributes: ['id'],
    })

    return existing !== null
  }

  async emitDeadlineReminderEvent(
    companyId: string,
    status: CompanyStatusEnum,
    eventType: CompanyDeadlineReminderEventType,
    tier: CompanyReminderTierEnum,
    dueDateIso: string,
  ): Promise<void> {
    this.logger.info(
      `Emitting ${eventType} (${tier}) event for company ${companyId} (due ${dueDateIso})`,
      { context: LOGGING_CONTEXT, companyId, eventType, tier, dueDateIso },
    )

    // Autocommitted on its own pool connection, outside the caller's CLS
    // transaction. The deadline-reminder task is the only caller, and it runs
    // on its advisory lock's transaction for the whole run:
    // - the event is the record that a reminder went out (and the dedupe
    //   marker for the next run), and the send cannot be rolled back, so the
    //   event must not be either, by a later failure in the same run;
    // - the insert's `company_id` foreign key takes FOR KEY SHARE on the
    //   company, which on the lock's transaction would be held until the run
    //   ends and block an admin's `updateDueDate` (FOR UPDATE) behind it.
    await this.companyEventModel.create(
      {
        companyId,
        eventType,
        status,
        reason: dueDateIso,
        reminderTier: tier,
      },
      { transaction: null },
    )
  }
}
