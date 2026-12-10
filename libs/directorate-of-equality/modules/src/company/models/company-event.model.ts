// Association annotations use a type-only alias — see `src/models.ts`.
import { BelongsTo, Column, DataType, ForeignKey } from 'sequelize-typescript'

import { ImmutableModel, ImmutableTable } from '@dmr.is/shared-models-base'

import { DoeModels } from '../../constants'
import {
  NoticeOutboxChannelEnum,
  NoticeOutboxKindEnum,
} from '../../notice-outbox/models/notice-outbox.enums'
import type { ReportTypeEnum } from '../../report/models/report.enums'
import { UserModel } from '../../user/models/user.model'
import type { CompanyEventDto } from '../dto/company-event.dto'
import { CompanySectorEnum, CompanyStatusEnum } from './company.enums'
import type { CompanyModel as CompanyModelRef } from './company.model'
import { CompanyModel } from './company.model'

/**
 * Timeline event types for a company. Mirrors the report-event pattern but
 * scoped to the company lifecycle.
 *
 *   CREATED        → the company was registered. Origin point of the timeline;
 *                    no from/to status (status holds the initial status).
 *   STATUS_CHANGED → an admin moved the company between ACTIVE/INACTIVE.
 *                    Carries from/to status and an optional reason.
 *   FINES_STARTED  → an admin flagged the company as being in the daily-fines
 *                    process (handled outside this system). No from/to status;
 *                    carries an optional reason.
 *   FINES_STOPPED  → an admin cleared the daily-fines flag. No from/to status;
 *                    carries an optional reason.
 *   QUARANTINED    → an admin halted the company (all outbound activity
 *                    suspended). No from/to status; carries an optional reason.
 *   UNQUARANTINED  → an admin lifted the quarantine. No from/to status;
 *                    carries an optional reason.
 *   EQUALITY_REPORT_DEADLINE_REMINDER_SENT / SALARY_REPORT_DEADLINE_REMINDER_SENT
 *                  → emitted by the report-deadline-reminder task when a
 *                    6-months-before notification is sent. `reason` holds the
 *                    ISO due date being reminded about, which makes the task
 *                    idempotent per cycle (a new due date re-arms the reminder).
 *   EQUALITY_REPORT_DEADLINE_REMINDER_NO_EMAIL / SALARY_REPORT_DEADLINE_REMINDER_NO_EMAIL
 *                  → emitted by the same task when a reminder is due but the
 *                    company has no email on file, so nothing could be sent.
 *                    Same `reason`/idempotency rule as the SENT events: one row
 *                    per company per due date, not one per run.
 *   EQUALITY_REPORT_DEADLINE_REMINDER_UNDELIVERED / SALARY_REPORT_DEADLINE_REMINDER_UNDELIVERED
 *                  → emitted by the same task, with mailbox delivery on, when
 *                    the reminder's delivery through One ran out of attempts
 *                    without being sent. No later run will finish it.
 *                    Same `reason`/idempotency rule as the SENT events.
 *   EQUALITY_REPORT_DEADLINE_REMINDER_UNCONFIRMED / SALARY_REPORT_DEADLINE_REMINDER_UNCONFIRMED
 *                  → the same, when whether One sent it is unknown
 *                    (UNCERTAIN, or interrupted mid-call). A person must check
 *                    One; it may well be in the mailbox. Same rule.
 *   PARTNER_DELEGATION_GRANTED / PARTNER_DELEGATION_REVOKED
 *                  → the company allowed a vendor client to act for it, or
 *                    withdrew that. `reason` names the firm. `actor_user_id` is
 *                    null on the self-service path, where the person is
 *                    recorded on the delegation row instead.
 *   CUSTOM_EMAIL_SENT / _FAILED / _SKIPPED / _UNCONFIRMED
 *                  → an admin-authored message, one row per company per send.
 *                    `reason` holds the subject and `companyEmailId` points at
 *                    the batch. Every outcome is recorded: a mail that
 *                    never went out is the one an admin most needs to see.
 *   EQUALITY_REPORT_DUE_DATE_CHANGED / SALARY_REPORT_DUE_DATE_CHANGED
 *                  → an admin moved the company's next-due date by hand.
 *                    `fromDueAt`/`toDueAt` carry the old and new date;
 *                    `fromDueAt` is null when the company had no date yet.
 *                    Carries an optional reason.
 *                    Approval overwrites the date again without an event of
 *                    this type — the report's own STATUS_CHANGED covers that.
 *   REPORT_NOTICE_SENT / REPORT_NOTICE_FAILED
 *                  → the notice outbox settled one of a report's notices
 *                    (receipt, approval, denial): sent through `channel`, or
 *                    given up on. `noticeKind` says which notice, `reportId`
 *                    which report, `reason` why it failed. Logged on the
 *                    filing company only, once per settle: a re-drive that
 *                    finds the letter already sent settles DONE again and
 *                    logs again only if the row had left DONE in between.
 *   COMMENT_NOTIFICATION_SENT / _FAILED / _SKIPPED
 *                  → a reviewer's external comment was emailed to the
 *                    report's contact, the send failed, or the report had no
 *                    usable address. `actorUserId` is the reviewer.
 *   SECTOR_CHANGED → an admin reclassified the company's sector by hand.
 *                    `fromSector`/`toSector` carry the old and new value.
 *                    Recorded because sector decides what the company owes
 *                    and may file: a RADUNEYTI company owes a salary report
 *                    whatever its size, and a SVEITARFELAG company may file
 *                    one without equality coverage.
 */
export enum CompanyEventTypeEnum {
  CREATED = 'CREATED',
  STATUS_CHANGED = 'STATUS_CHANGED',
  FINES_STARTED = 'FINES_STARTED',
  FINES_STOPPED = 'FINES_STOPPED',
  QUARANTINED = 'QUARANTINED',
  UNQUARANTINED = 'UNQUARANTINED',
  EQUALITY_REPORT_DEADLINE_REMINDER_SENT = 'EQUALITY_REPORT_DEADLINE_REMINDER_SENT',
  SALARY_REPORT_DEADLINE_REMINDER_SENT = 'SALARY_REPORT_DEADLINE_REMINDER_SENT',
  EQUALITY_REPORT_DEADLINE_REMINDER_NO_EMAIL = 'EQUALITY_REPORT_DEADLINE_REMINDER_NO_EMAIL',
  SALARY_REPORT_DEADLINE_REMINDER_NO_EMAIL = 'SALARY_REPORT_DEADLINE_REMINDER_NO_EMAIL',
  EQUALITY_REPORT_DEADLINE_REMINDER_UNDELIVERED = 'EQUALITY_REPORT_DEADLINE_REMINDER_UNDELIVERED',
  SALARY_REPORT_DEADLINE_REMINDER_UNDELIVERED = 'SALARY_REPORT_DEADLINE_REMINDER_UNDELIVERED',
  EQUALITY_REPORT_DEADLINE_REMINDER_UNCONFIRMED = 'EQUALITY_REPORT_DEADLINE_REMINDER_UNCONFIRMED',
  SALARY_REPORT_DEADLINE_REMINDER_UNCONFIRMED = 'SALARY_REPORT_DEADLINE_REMINDER_UNCONFIRMED',
  API_KEY_ISSUED = 'API_KEY_ISSUED',
  API_KEY_REVOKED = 'API_KEY_REVOKED',
  PARTNER_DELEGATION_GRANTED = 'PARTNER_DELEGATION_GRANTED',
  PARTNER_DELEGATION_REVOKED = 'PARTNER_DELEGATION_REVOKED',
  CUSTOM_EMAIL_SENT = 'CUSTOM_EMAIL_SENT',
  CUSTOM_EMAIL_FAILED = 'CUSTOM_EMAIL_FAILED',
  CUSTOM_EMAIL_SKIPPED = 'CUSTOM_EMAIL_SKIPPED',
  CUSTOM_EMAIL_UNCONFIRMED = 'CUSTOM_EMAIL_UNCONFIRMED',
  EQUALITY_REPORT_DUE_DATE_CHANGED = 'EQUALITY_REPORT_DUE_DATE_CHANGED',
  SALARY_REPORT_DUE_DATE_CHANGED = 'SALARY_REPORT_DUE_DATE_CHANGED',
  SECTOR_CHANGED = 'SECTOR_CHANGED',
  REPORT_NOTICE_SENT = 'REPORT_NOTICE_SENT',
  REPORT_NOTICE_FAILED = 'REPORT_NOTICE_FAILED',
  COMMENT_NOTIFICATION_SENT = 'COMMENT_NOTIFICATION_SENT',
  COMMENT_NOTIFICATION_FAILED = 'COMMENT_NOTIFICATION_FAILED',
  COMMENT_NOTIFICATION_SKIPPED = 'COMMENT_NOTIFICATION_SKIPPED',
}

/** The two manual due-date moves, one per report kind. */
export type CompanyDueDateChangedEventType =
  | CompanyEventTypeEnum.EQUALITY_REPORT_DUE_DATE_CHANGED
  | CompanyEventTypeEnum.SALARY_REPORT_DUE_DATE_CHANGED

/** The outcomes one company can have within a custom-email batch. */
export type CompanyCustomEmailEventType =
  | CompanyEventTypeEnum.CUSTOM_EMAIL_SENT
  | CompanyEventTypeEnum.CUSTOM_EMAIL_FAILED
  | CompanyEventTypeEnum.CUSTOM_EMAIL_SKIPPED
  | CompanyEventTypeEnum.CUSTOM_EMAIL_UNCONFIRMED

/** A send to a company about one report: its notices and comment mail. */
export type CompanyReportSendEventType =
  | CompanyEventTypeEnum.REPORT_NOTICE_SENT
  | CompanyEventTypeEnum.REPORT_NOTICE_FAILED
  | CompanyEventTypeEnum.COMMENT_NOTIFICATION_SENT
  | CompanyEventTypeEnum.COMMENT_NOTIFICATION_FAILED
  | CompanyEventTypeEnum.COMMENT_NOTIFICATION_SKIPPED

/**
 * Deadline-reminder event types the reminder task may emit — the
 * reminder-sent outcomes, the no-email-on-file outcomes and the mailbox
 * deliveries that stopped undelivered or unconfirmed. The kind of report
 * lives in the event type; which milestone fired lives in `reminderTier`. All
 * carry the ISO due date in `reason` and are deduped on
 * (companyId, eventType, reminderTier, reason).
 */
export type CompanyDeadlineReminderEventType =
  | CompanyEventTypeEnum.EQUALITY_REPORT_DEADLINE_REMINDER_SENT
  | CompanyEventTypeEnum.SALARY_REPORT_DEADLINE_REMINDER_SENT
  | CompanyEventTypeEnum.EQUALITY_REPORT_DEADLINE_REMINDER_NO_EMAIL
  | CompanyEventTypeEnum.SALARY_REPORT_DEADLINE_REMINDER_NO_EMAIL
  | CompanyEventTypeEnum.EQUALITY_REPORT_DEADLINE_REMINDER_UNDELIVERED
  | CompanyEventTypeEnum.SALARY_REPORT_DEADLINE_REMINDER_UNDELIVERED
  | CompanyEventTypeEnum.EQUALITY_REPORT_DEADLINE_REMINDER_UNCONFIRMED
  | CompanyEventTypeEnum.SALARY_REPORT_DEADLINE_REMINDER_UNCONFIRMED

/**
 * Which deadline milestone a reminder event records. The reminder task walks
 * these as contiguous bands (each owns the range down to the next), so a
 * deadline sits in exactly one tier at a time:
 *
 *   SIX_MONTHS → due in (2 months, 6 months]
 *   TWO_MONTHS → due in (2 weeks, 2 months]
 *   TWO_WEEKS  → due in (now, 2 weeks]
 *   DUE        → due today or overdue
 *
 * Null for every non-reminder event.
 */
export enum CompanyReminderTierEnum {
  SIX_MONTHS = 'SIX_MONTHS',
  TWO_MONTHS = 'TWO_MONTHS',
  TWO_WEEKS = 'TWO_WEEKS',
  DUE = 'DUE',
}

type CompanyEventAttributes = {
  companyId: string
  eventType: CompanyEventTypeEnum
  actorUserId: string | null
  status: CompanyStatusEnum
  fromStatus: CompanyStatusEnum | null
  toStatus: CompanyStatusEnum | null
  reason: string | null
  reminderTier: CompanyReminderTierEnum | null
  companyEmailId: string | null
  fromDueAt: Date | null
  toDueAt: Date | null
  fromSector: CompanySectorEnum | null
  toSector: CompanySectorEnum | null
  reportId: string | null
  noticeKind: NoticeOutboxKindEnum | null
  channel: NoticeOutboxChannelEnum | null
}

type CompanyEventCreateAttributes = {
  companyId: string
  eventType: CompanyEventTypeEnum
  actorUserId?: string | null
  status: CompanyStatusEnum
  fromStatus?: CompanyStatusEnum | null
  toStatus?: CompanyStatusEnum | null
  reason?: string | null
  reminderTier?: CompanyReminderTierEnum | null
  companyEmailId?: string | null
  fromDueAt?: Date | null
  toDueAt?: Date | null
  fromSector?: CompanySectorEnum | null
  toSector?: CompanySectorEnum | null
  reportId?: string | null
  noticeKind?: NoticeOutboxKindEnum | null
  channel?: NoticeOutboxChannelEnum | null
}

@ImmutableTable({ tableName: DoeModels.COMPANY_EVENT })
export class CompanyEventModel extends ImmutableModel<
  CompanyEventAttributes,
  CompanyEventCreateAttributes
> {
  @ForeignKey(() => CompanyModel)
  @Column({ type: DataType.UUID, allowNull: false, field: 'company_id' })
  companyId!: string

  @Column({
    type: DataType.ENUM(...Object.values(CompanyEventTypeEnum)),
    allowNull: false,
    field: 'event_type',
  })
  eventType!: CompanyEventTypeEnum

  @ForeignKey(() => UserModel)
  @Column({ type: DataType.UUID, allowNull: true, field: 'actor_user_id' })
  actorUserId!: string | null

  @Column({
    type: DataType.ENUM(...Object.values(CompanyStatusEnum)),
    allowNull: false,
  })
  status!: CompanyStatusEnum

  @Column({
    type: DataType.ENUM(...Object.values(CompanyStatusEnum)),
    allowNull: true,
    field: 'from_status',
  })
  fromStatus!: CompanyStatusEnum | null

  @Column({
    type: DataType.ENUM(...Object.values(CompanyStatusEnum)),
    allowNull: true,
    field: 'to_status',
  })
  toStatus!: CompanyStatusEnum | null

  @Column({ type: DataType.TEXT, allowNull: true })
  reason!: string | null

  @Column({
    type: DataType.ENUM(...Object.values(CompanyReminderTierEnum)),
    allowNull: true,
    field: 'reminder_tier',
  })
  reminderTier!: CompanyReminderTierEnum | null

  /*
   * The custom-email batch this event belongs to, null for every other type.
   *
   * A plain nullable column rather than a `@ForeignKey`: a decorator pointed at
   * `company_email` would make `company` import `company-email`, which already
   * imports `company`. The migration adds the real FK constraint.
   */
  @Column({ type: DataType.UUID, allowNull: true, field: 'company_email_id' })
  companyEmailId!: string | null

  // Old and new date on a *_DUE_DATE_CHANGED event, null on every other type.
  @Column({ type: DataType.DATE, allowNull: true, field: 'from_due_at' })
  fromDueAt!: Date | null

  @Column({ type: DataType.DATE, allowNull: true, field: 'to_due_at' })
  toDueAt!: Date | null

  // Old and new sector on a SECTOR_CHANGED event, null on every other type.
  @Column({
    type: DataType.ENUM(...Object.values(CompanySectorEnum)),
    allowNull: true,
    field: 'from_sector',
  })
  fromSector!: CompanySectorEnum | null

  @Column({
    type: DataType.ENUM(...Object.values(CompanySectorEnum)),
    allowNull: true,
    field: 'to_sector',
  })
  toSector!: CompanySectorEnum | null

  /*
   * The report a REPORT_NOTICE_* or COMMENT_NOTIFICATION_* event is about,
   * null on every other type. A plain column for the same reason as
   * `companyEmailId`; the migration adds the FK, ON DELETE SET NULL so a
   * deleted report leaves the record of what was sent.
   */
  @Column({ type: DataType.UUID, allowNull: true, field: 'report_id' })
  reportId!: string | null

  // Which notice a REPORT_NOTICE_* event records, null on every other type.
  @Column({
    type: DataType.ENUM(...Object.values(NoticeOutboxKindEnum)),
    allowNull: true,
    field: 'notice_kind',
  })
  noticeKind!: NoticeOutboxKindEnum | null

  // How a REPORT_NOTICE_SENT or COMMENT_NOTIFICATION_SENT went out; null on
  // every other event.
  @Column({
    type: DataType.ENUM(...Object.values(NoticeOutboxChannelEnum)),
    allowNull: true,
  })
  channel!: NoticeOutboxChannelEnum | null

  @BelongsTo(() => CompanyModel, { foreignKey: 'companyId', as: 'company' })
  company?: CompanyModelRef

  @BelongsTo(() => UserModel, { foreignKey: 'actorUserId', as: 'actor' })
  actor?: UserModel | null

  /**
   * `reportType` is not a column: it comes from the report `report_id`
   * names, which the caller looks up (see `getByCompanyId`). Passed in
   * rather than defaulted so a caller cannot forget it silently.
   */
  static fromModel(
    model: CompanyEventModel,
    reportType: ReportTypeEnum | null,
  ): CompanyEventDto {
    return {
      id: model.id,
      companyId: model.companyId,
      eventType: model.eventType,
      actorUserId: model.actorUserId,
      actorName: model.actor
        ? `${model.actor.firstName} ${model.actor.lastName}`
        : null,
      status: model.status,
      fromStatus: model.fromStatus,
      toStatus: model.toStatus,
      reason: model.reason,
      reminderTier: model.reminderTier,
      companyEmailId: model.companyEmailId,
      fromDueAt: model.fromDueAt,
      toDueAt: model.toDueAt,
      fromSector: model.fromSector,
      toSector: model.toSector,
      reportId: model.reportId,
      noticeKind: model.noticeKind,
      channel: model.channel,
      reportType,
      createdAt: model.createdAt,
    }
  }

  fromModel(reportType: ReportTypeEnum | null): CompanyEventDto {
    return CompanyEventModel.fromModel(this, reportType)
  }
}
