import { IsIn, Matches } from 'class-validator'

import {
  ApiBoolean,
  ApiDateTime,
  ApiDto,
  ApiDtoArray,
  ApiEnum,
  ApiNumber,
  ApiOptionalDateTime,
  ApiOptionalDto,
  ApiOptionalEnum,
  ApiOptionalString,
  ApiString,
  ApiUUId,
} from '@dmr.is/decorators'

import {
  MailboxDeliveryKindEnum,
  MailboxDeliveryStatusEnum,
  MailboxDeliveryStepEnum,
} from '../../mailbox-delivery/models/mailbox-delivery.enums'
import { NoticeReasonEnum } from '../../notice-dispatch/notice-dispatch.reasons'
import { ReportTypeEnum } from '../../report/models/report.enums'

/**
 * What a person can see of a mailbox delivery. `last_error` is deliberately
 * absent: it may hold One's own message, which can echo the recipient's
 * kennitala or name, and must never be shown in a UI unfiltered.
 */
export class NoticeIssueDeliveryDto {
  @ApiUUId()
  id!: string

  @ApiEnum(MailboxDeliveryKindEnum, { enumName: 'MailboxDeliveryKindEnum' })
  kind!: MailboxDeliveryKindEnum

  @ApiEnum(MailboxDeliveryStatusEnum, {
    enumName: 'MailboxDeliveryStatusEnum',
  })
  status!: MailboxDeliveryStatusEnum

  @ApiNumber()
  attempts!: number

  @ApiBoolean({ description: 'The attempts are used up.' })
  exhausted!: boolean

  @ApiBoolean({
    description:
      'A call to One may have gone through: UNCERTAIN, a call interrupted mid-way, or out of attempts with a filed document that may have reached the mailbox. Must be reconciled against One before anything is sent again.',
  })
  needsReconciling!: boolean

  @ApiBoolean({
    description: 'A worker holds a live lease and may be calling One now.',
  })
  inProgress!: boolean

  @ApiOptionalEnum(MailboxDeliveryStepEnum, {
    enumName: 'MailboxDeliveryStepEnum',
    nullable: true,
    description:
      'For a delivery that needs reconciling, the call in doubt: CREATE_DOCUMENT (look in One for a document under the case) or SEND_DOC_TO_ISLAND_IS (check whether that document reached the mailbox).',
  })
  uncertainStep!: MailboxDeliveryStepEnum | null

  @ApiOptionalString({
    nullable: true,
    description: "One's case number, to look the case up in One.",
  })
  oneCaseNumber!: string | null

  @ApiOptionalString({
    nullable: true,
    description: "The document's ItemID in One, once filed.",
  })
  oneDocumentItemId!: string | null

  @ApiOptionalString({
    nullable: true,
    description:
      "One's ErrorNumber in its loggable form: the code, or a withheld marker.",
  })
  lastErrorNumber!: string | null

  @ApiOptionalDateTime({ nullable: true })
  lastAttemptAt!: Date | null

  @ApiOptionalDateTime({ nullable: true })
  sentAt!: Date | null
}

/**
 * Where a row stands, worked out by the API so the page shows one tag and
 * offers one act without re-deriving the delivery flags.
 */
export enum NoticeIssueStatusEnum {
  /** A call to One may have gone through: check One, then settle it. */
  UNCERTAIN = 'UNCERTAIN',
  /** Given up: the company was not told until someone sends it again. */
  FAILED = 'FAILED',
  /** A reminder delivery out of attempts. Not sent again by itself. */
  STOPPED = 'STOPPED',
  /** A worker holds a live lease on its delivery and may be calling One now. */
  IN_PROGRESS = 'IN_PROGRESS',
  /** Still PENDING past the overdue limit, for the reason given. Goes by itself. */
  HELD = 'HELD',
}

/** What a row is about: a report notice, or a deadline reminder. */
export enum NoticeIssueKindEnum {
  REPORT_SUBMITTED = 'REPORT_SUBMITTED',
  REPORT_APPROVED = 'REPORT_APPROVED',
  REPORT_DENIED = 'REPORT_DENIED',
  SALARY_REPORT_DEADLINE_REMINDER = 'SALARY_REPORT_DEADLINE_REMINDER',
  EQUALITY_REPORT_DEADLINE_REMINDER = 'EQUALITY_REPORT_DEADLINE_REMINDER',
}

/** How a row's letter goes, or went, to the company. */
export enum NoticeIssueChannelEnum {
  EMAIL = 'EMAIL',
  /** The company's island.is mailbox, through One. */
  MAILBOX = 'MAILBOX',
}

/** The one act a row offers, if any. */
export enum NoticeIssueActionEnum {
  /** `retryNotice` with the row's `noticeId`. */
  RETRY = 'RETRY',
  /** `reconcileDelivery` with the row's `delivery.id`, after checking One. */
  RECONCILE = 'RECONCILE',
}

/**
 * One row of the Tilkynningar page: a FAILED or overdue notice, or a stopped
 * deadline reminder delivery (which has no notice and no report).
 */
export class NoticeIssueRowDto {
  @ApiUUId({ description: 'The notice id, or the delivery id for a reminder.' })
  id!: string

  @ApiEnum(NoticeIssueStatusEnum, { enumName: 'NoticeIssueStatusEnum' })
  status!: NoticeIssueStatusEnum

  @ApiOptionalEnum(NoticeIssueActionEnum, {
    enumName: 'NoticeIssueActionEnum',
    nullable: true,
  })
  action!: NoticeIssueActionEnum | null

  @ApiEnum(NoticeIssueChannelEnum, {
    enumName: 'NoticeIssueChannelEnum',
    description:
      'MAILBOX once its mailbox delivery got past CreateCase, and for a reminder; EMAIL for a failed notice that never reached One. A held notice shows the way it would go now.',
  })
  channel!: NoticeIssueChannelEnum

  @ApiEnum(NoticeIssueKindEnum, { enumName: 'NoticeIssueKindEnum' })
  kind!: NoticeIssueKindEnum

  @ApiOptionalEnum(NoticeReasonEnum, {
    enumName: 'NoticeReasonEnum',
    nullable: true,
    description:
      "Why the notice stopped, read off the dispatcher's own text (`classifyNoticeReason`). Null for a reminder, or a notice with no reason.",
  })
  reason!: NoticeReasonEnum | null

  @ApiOptionalString({ nullable: true, description: 'Null for a reminder.' })
  noticeId!: string | null

  @ApiOptionalString({ nullable: true, description: 'Null for a reminder.' })
  reportId!: string | null

  @ApiOptionalString({ nullable: true })
  reportIdentifier!: string | null

  @ApiOptionalEnum(ReportTypeEnum, {
    enumName: 'ReportTypeEnum',
    nullable: true,
    description:
      "The report's type, so a notice reads as e.g. a denied equality report. Null for a reminder, whose kind already names it.",
  })
  reportType!: ReportTypeEnum | null

  @ApiOptionalString({ nullable: true })
  companyName!: string | null

  @ApiOptionalDateTime({
    nullable: true,
    description:
      'When it was given up (FAILED), queued (overdue), or last attempted (reminder).',
  })
  date!: Date | null

  @ApiOptionalDto(NoticeIssueDeliveryDto, { nullable: true })
  delivery!: NoticeIssueDeliveryDto | null

  @ApiBoolean({
    description:
      "Whether the company's island.is mailbox is open now: ONESYSTEMS_ENABLED on and the company on the mailbox allowlist. While it is closed, a notice with no email address has nowhere to go and a mailbox delivery cannot finish.",
  })
  mailboxOpen!: boolean

  @ApiBoolean({
    description:
      'The letter can only go through the mailbox: a receipt, a reminder, or a notice whose document is filed in One and not sent. Sending it waits while the mailbox is closed.',
  })
  mailboxOnly!: boolean
}

export class NoticeIssuesDto {
  @ApiDtoArray(NoticeIssueRowDto, {
    description:
      'Rows needing a person first (UNCERTAIN, FAILED), then STOPPED, IN_PROGRESS and HELD; oldest first within each. At most 100 of each source.',
  })
  items!: NoticeIssueRowDto[]

  @ApiNumber({
    description:
      'All FAILED notices, overdue notices and stopped reminder deliveries; `items` may hold fewer.',
  })
  total!: number
}

/** A letter that reached a company's mailbox. */
export class RecentDeliveryDto {
  @ApiDto(NoticeIssueDeliveryDto)
  delivery!: NoticeIssueDeliveryDto

  @ApiUUId()
  companyId!: string

  @ApiOptionalString({ nullable: true })
  companyName!: string | null
}

export class OneSystemsCheckDto {
  @ApiBoolean({ description: 'A fresh Login to One succeeded.' })
  ok!: boolean

  @ApiOptionalString({
    nullable: true,
    description:
      'Why it failed: operation, reason and HTTP status, e.g. "Login HTTP 401". Nothing personal.',
  })
  reason!: string | null

  @ApiDateTime()
  checkedAt!: Date
}

export const RECONCILE_OUTCOMES = ['SENT', 'NOT_SENT'] as const
export type ReconcileOutcome = (typeof RECONCILE_OUTCOMES)[number]

export class ReconcileDeliveryDto {
  @ApiString({
    enum: RECONCILE_OUTCOMES,
    description:
      'What One shows, checked by a person: SENT, it reached the mailbox; NOT_SENT, it did not.',
  })
  @IsIn(RECONCILE_OUTCOMES)
  outcome!: ReconcileOutcome

  @ApiOptionalString({
    maxLength: 100,
    description:
      "The document's ItemID in One. Required for SENT when the delivery has none; for NOT_SENT, give it when One holds the document unsent, so it is sent rather than filed again.",
  })
  @Matches(/^[A-Za-z0-9._-]+$/)
  documentItemId?: string
}
