import { CompanyEventDto } from '../company/dto/company-event.dto'
import {
  CompanySectorEnum,
  CompanyStatusEnum,
} from '../company/models/company.enums'
import {
  CompanyCustomEmailEventType,
  CompanyDeadlineReminderEventType,
  CompanyDueDateChangedEventType,
  CompanyReminderTierEnum,
  CompanyReportSendEventType,
} from '../company/models/company-event.model'
import {
  NoticeOutboxChannelEnum,
  NoticeOutboxKindEnum,
} from '../notice-outbox/models/notice-outbox.enums'

/** One send to a company about one of its reports. */
export type ReportSendEvent = {
  reportId: string
  eventType: CompanyReportSendEventType
  /** On REPORT_NOTICE_* events: which notice. */
  noticeKind?: NoticeOutboxKindEnum | null
  /** How it went out, on a *_SENT event. */
  channel?: NoticeOutboxChannelEnum | null
  /** On REPORT_NOTICE_FAILED only: the `NoticeReasonEnum` code. */
  reason?: string | null
  /** The reviewer behind a comment notification. */
  actorUserId?: string | null
}

export interface ICompanyEventService {
  /** Origin event for a freshly registered company. */
  emitCreated(
    companyId: string,
    status: CompanyStatusEnum,
    actorUserId?: string | null,
  ): Promise<void>

  /** Records an ACTIVE/INACTIVE transition with optional reason. */
  emitStatusChanged(
    companyId: string,
    fromStatus: CompanyStatusEnum,
    toStatus: CompanyStatusEnum,
    actorUserId?: string | null,
    reason?: string | null,
  ): Promise<void>

  /** Records the company being flagged into the daily-fines process. */
  emitFinesStarted(
    companyId: string,
    status: CompanyStatusEnum,
    actorUserId?: string | null,
    reason?: string | null,
  ): Promise<void>

  /** Records the company being cleared from the daily-fines process. */
  emitFinesStopped(
    companyId: string,
    status: CompanyStatusEnum,
    actorUserId?: string | null,
    reason?: string | null,
  ): Promise<void>

  /** Records the company being quarantined (all outbound activity halted). */
  emitQuarantined(
    companyId: string,
    status: CompanyStatusEnum,
    actorUserId?: string | null,
    reason?: string | null,
  ): Promise<void>

  /** Records the company's quarantine being lifted. */
  emitUnquarantined(
    companyId: string,
    status: CompanyStatusEnum,
    actorUserId?: string | null,
    reason?: string | null,
  ): Promise<void>

  /**
   * Records an admin moving the company's next-due date by hand, with an
   * optional reason. `fromDueAt` is null when the company had no date before.
   */
  emitDueDateChanged(
    companyId: string,
    status: CompanyStatusEnum,
    eventType: CompanyDueDateChangedEventType,
    fromDueAt: Date | null,
    toDueAt: Date,
    actorUserId: string,
    reason?: string | null,
  ): Promise<void>

  /** Records an admin reclassifying the company's sector by hand. */
  emitSectorChanged(
    companyId: string,
    status: CompanyStatusEnum,
    fromSector: CompanySectorEnum,
    toSector: CompanySectorEnum,
    actorUserId: string,
  ): Promise<void>

  /**
   * Records an API key being minted for the company.
   *
   * `actorUserId` is the issuing reviewer on the admin path and null on the
   * island.is self-service path — there is no `doe_user` row for a company's own
   * representative, and `company_event.actor_user_id` is a `doe_user` FK. The
   * person behind a self-service issuance is recorded on the key row instead
   * (`doe_api_key.created_by_national_id`); see db/README.md → "API keys".
   *
   * `keyId` goes into `reason` so the timeline entry names which key, the same
   * way reminder events carry their due date there.
   */
  emitApiKeyIssued(
    companyId: string,
    status: CompanyStatusEnum,
    keyId: string,
    actorUserId?: string | null,
  ): Promise<void>

  /** Records an API key being revoked. `keyId` is carried in `reason`. */
  emitApiKeyRevoked(
    companyId: string,
    status: CompanyStatusEnum,
    keyId: string,
    actorUserId?: string | null,
    reason?: string | null,
  ): Promise<void>

  /**
   * Records a company allowing a vendor client to act for it. `firm` — the
   * firm's name and kennitala — goes into `reason`. The person who granted it
   * is on the delegation row, since they have no `doe_user` row.
   */
  emitPartnerDelegationGranted(
    companyId: string,
    status: CompanyStatusEnum,
    firm: string,
  ): Promise<void>

  /** Records a delegation being withdrawn. `firm` goes into `reason`. */
  emitPartnerDelegationRevoked(
    companyId: string,
    status: CompanyStatusEnum,
    firm: string,
    actorUserId?: string | null,
  ): Promise<void>

  /**
   * Records one company's outcome within a custom-email batch — delivered,
   * failed, or skipped before it was ever attempted.
   *
   * `subject` goes into `reason`, the way reminder events carry their due date.
   * `companyEmailId` is what lets the timeline fetch the message body. `detail`
   * is appended after an em dash on the two non-delivery outcomes only.
   *
   * `options.autocommit` writes the entry outside any CLS transaction. The batch task
   * runs outside a request and needs none; a reconcile request does, because
   * the recipient it records is already committed.
   */
  emitCustomEmailOutcome(
    companyId: string,
    status: CompanyStatusEnum,
    eventType: CompanyCustomEmailEventType,
    companyEmailId: string,
    subject: string,
    actorUserId?: string | null,
    detail?: string | null,
    options?: { autocommit?: boolean },
  ): Promise<void>

  /** All events for a company, oldest first — used to build the timeline. */
  getByCompanyId(companyId: string): Promise<CompanyEventDto[]>

  /**
   * True if a deadline event of `eventType` at `tier` was already recorded for
   * this exact `dueDateIso`. Used by the reminder task to stay idempotent across
   * daily runs and multiple containers — covers both the reminder-sent and
   * no-email outcomes, per milestone.
   */
  hasDeadlineReminderEvent(
    companyId: string,
    eventType: CompanyDeadlineReminderEventType,
    tier: CompanyReminderTierEnum,
    dueDateIso: string,
  ): Promise<boolean>

  /**
   * Records a deadline-reminder outcome for one milestone (`tier`) — either the
   * reminder being sent or there being no email on file (per `eventType`).
   * `dueDateIso` (stored in `reason`) is the due date being reminded about.
   *
   * Always written outside any ambient transaction (`transaction: null`), so
   * it commits the moment it is written: it records something that already
   * happened outside the database, and a caller's later rollback must not
   * un-record it.
   */
  emitDeadlineReminderEvent(
    companyId: string,
    status: CompanyStatusEnum,
    eventType: CompanyDeadlineReminderEventType,
    tier: CompanyReminderTierEnum,
    dueDateIso: string,
  ): Promise<void>

  /**
   * Records a send about one report on its filing company's timeline.
   * Resolves the company from the report. Autocommitted, and never throws: a
   * lost entry must not fail the send it records.
   */
  emitReportSend(event: ReportSendEvent): Promise<void>
}

export const ICompanyEventService = Symbol('ICompanyEventService')
