import { ReportModel } from '../report/models/report.model'
import { ReportCommentModel } from '../report-comment/models/report-comment.model'
import { PartnerClientApplicationDecisionMailInput } from './templates/partner-client-application-decision.template'
import { ReportApprovedMailOptions } from './templates/report-approved.template'
import { ReportDeadlineReminderInput } from './templates/report-deadline-reminder.template'

/**
 * One document attached to an outbound message.
 *
 * `label` is Icelandic prose, not the file name: the body lists what is attached
 * so a reader with two PDFs can tell which is which, and "úrbótaáætlun" reads
 * better there than "urbotaaetlun-<uuid>.pdf".
 *
 * The mail module deliberately does not know how to *produce* these. Callers
 * hand it finished buffers, which keeps `IDoeMailService` free of a dependency
 * on `IReportPdfService` (and puppeteer) for the messages that carry no
 * documents at all.
 */
export type ReportMailAttachment = {
  filename: string
  content: Buffer
  label: string
}

/**
 * How a report notice ended, so a caller that retries can tell a send worth
 * retrying (`FAILED`, SES refused or threw) from one that never will succeed
 * (`NO_RECIPIENT`, the report has no usable contact or admin email).
 */
export enum ReportMailOutcome {
  SENT = 'SENT',
  NO_RECIPIENT = 'NO_RECIPIENT',
  FAILED = 'FAILED',
}

export interface IDoeMailService {
  /** Best-effort; never throws. The outcome is for the company timeline. */
  sendExternalCommentNotification(
    report: ReportModel,
    comment: ReportCommentModel,
  ): Promise<ReportMailOutcome>

  /**
   * Notifies the company that its report was denied, with the reviewer's
   * `denialReason` as the body.
   *
   * Never throws: a failed send is logged and returned as the outcome. The
   * notice outbox retries on `FAILED`.
   */
  sendReportDenied(
    report: ReportModel,
    denialReason: string,
  ): Promise<ReportMailOutcome>

  /**
   * Notifies the company that its report was approved, attaching the documents
   * the approval produced — the report PDF, plus the úrbótaáætlun PDF for a
   * salary report.
   *
   * Never throws, like `sendReportDenied`.
   *
   * ⚠️ **The outcome has a consequence here**: the caller archives the same
   * attachments to S3 as the Directorate's record of what the company received,
   * only on `SENT`. Archiving a send that never happened puts a false yes in
   * front of an auditor.
   *
   * `options.serviceSurvey` appends Jafnréttisstofa's service survey link;
   * off when omitted.
   */
  sendReportApproved(
    report: ReportModel,
    attachments: ReportMailAttachment[],
    options?: ReportApprovedMailOptions,
  ): Promise<ReportMailOutcome>

  /**
   * Sends a 6-months-before reminder for an upcoming report deadline.
   * Throws on send failure so the caller can decide whether to record the
   * reminder as sent.
   */
  sendReportDeadlineReminder(
    to: string,
    input: ReportDeadlineReminderInput,
  ): Promise<void>

  /**
   * Sends one admin-authored message to one address.
   *
   * Routed through `IDoeMailService` rather than SES directly so a custom mail
   * arrives from the same `Jafnréttisstofa <…>` sender as the approval notice.
   *
   * `bodyHtml` must already be sanitised — the caller stores the body it
   * previews and sends, and sanitising in both places is how the stored and
   * delivered copies start to differ.
   *
   * Returns the outcome and never throws for a send failure, unlike the report
   * notices: this failure has somewhere to go — one recipient row, which records
   * the error and lets the rest of the batch continue.
   */
  sendCustomEmail(
    to: string,
    subject: string,
    bodyHtml: string,
    attachments?: ReportMailAttachment[],
  ): Promise<CustomEmailSendResult>

  /**
   * Tells an organisation the decision on its application to become a partner
   * client, at the contact address it gave.
   *
   * Never throws: the decision has already committed, so a failed send is
   * logged and returned, and the decision stands.
   */
  sendPartnerClientApplicationDecision(
    to: string,
    input: PartnerClientApplicationDecisionMailInput,
  ): Promise<CustomEmailSendResult>
}

export type { PartnerClientApplicationDecisionMailInput }

/** Outcome of one custom-email send. `error` is for the recipient row, not the reader. */
export type CustomEmailSendResult = { ok: true } | { ok: false; error: string }

export const IDoeMailService = Symbol('IDoeMailService')
