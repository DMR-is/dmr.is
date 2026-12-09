import { escapeHtml, formatDate } from '../mail/templates/format'
import {
  type ApprovedReport,
  buildReportApprovedHtml,
  buildReportApprovedSubject,
  ReportApprovedMailOptions,
} from '../mail/templates/report-approved.template'
import {
  buildReportDeadlineReminderHtml,
  buildReportDeadlineReminderSubject,
  ReportDeadlineReminderInput,
} from '../mail/templates/report-deadline-reminder.template'
import {
  buildReportDeniedHtml,
  buildReportDeniedSubject,
} from '../mail/templates/report-denied.template'
import { reportKindLabel } from '../mail/templates/report-labels'
import { ReportModel } from '../report/models/report.model'

/**
 * The letters a company receives in its island.is mailbox, one PDF each.
 *
 * The approved, denied and deadline-reminder letters carry the same text as
 * their emails: the body is the email's own HTML, so the two channels cannot
 * drift. The
 * submission receipt has no email to copy.
 *
 * TODO(Jafnréttisstofa): the letter text awaits Jafnréttisstofa's review, the
 * receipt's in particular.
 */
export type NoticeLetter = {
  /** The document's title in One and in the mailbox. */
  subject: string
  /** A complete HTML document for `IPdfRenderService.renderHtml`. */
  html: string
}

/**
 * Dated the day it is sent, like every letter: a receipt held for months (the
 * flag off, a quarantine) must not arrive dated months back. The day the
 * report arrived is in the body.
 */
export const buildSubmittedLetter = (
  report: Pick<ReportModel, 'type'>,
  companyName: string,
  receivedAt: Date,
  sentAt: Date,
): NoticeLetter => {
  const kind = reportKindLabel(report.type)
  const subject = `${kind} móttekin`

  return {
    subject,
    html: letterDocument({
      subject,
      companyName,
      date: sentAt,
      body: [
        `<h2>${escapeHtml(subject)}</h2>`,
        `<p>Jafnréttisstofu barst ${escapeHtml(
          kind.toLowerCase(),
        )} fyrirtækisins ${formatDate(receivedAt)}.</p>`,
        '<p>Fyrirtækinu verður tilkynnt um niðurstöðu yfirferðar.</p>',
      ].join(''),
    }),
  }
}

/**
 * `enclosures` names the documents merged in after the letter. The email's
 * "Skjalið er í viðhengi" line is left out: in the mailbox they are pages of
 * the same PDF, not attachments.
 */
export const buildApprovedLetter = (
  report: ApprovedReport,
  companyName: string,
  approvedAt: Date,
  enclosures: string[],
  options: ReportApprovedMailOptions,
): NoticeLetter => {
  const subject = buildReportApprovedSubject(report)

  return {
    subject,
    html: letterDocument({
      subject,
      companyName,
      date: approvedAt,
      body: buildReportApprovedHtml(report, [], options),
      enclosures,
    }),
  }
}

export const buildDeniedLetter = (
  report: Pick<ReportModel, 'type'>,
  companyName: string,
  deniedAt: Date,
  denialReason: string,
): NoticeLetter => {
  const subject = buildReportDeniedSubject(report)

  return {
    subject,
    html: letterDocument({
      subject,
      companyName,
      date: deniedAt,
      body: buildReportDeniedHtml(report, denialReason),
    }),
  }
}

/** `sentAt` is the letter's date: the run that sends it. */
export const buildDeadlineReminderLetter = (
  input: ReportDeadlineReminderInput,
  sentAt: Date,
): NoticeLetter => {
  const subject = buildReportDeadlineReminderSubject(input)

  return {
    subject,
    html: letterDocument({
      subject,
      companyName: input.companyName,
      date: sentAt,
      body: buildReportDeadlineReminderHtml(input),
    }),
  }
}

/**
 * A message an admin wrote on the company register, as a mailbox letter.
 *
 * `bodyHtml` must already have been through `simpleSanitize`, the pass
 * `CompanyEmailService` stores and emails. `enclosures` names the PDF
 * attachments merged in after the letter.
 */
export const buildCompanyMessageLetter = (
  subject: string,
  bodyHtml: string,
  companyName: string,
  sentAt: Date,
  enclosures: string[],
): NoticeLetter => ({
  subject,
  html: letterDocument({
    subject,
    companyName,
    date: sentAt,
    body: `<h2>${escapeHtml(subject)}</h2>${bodyHtml}`,
    enclosures,
  }),
})

/** `body` is trusted HTML: every interpolated value in it is escaped already. */
const letterDocument = ({
  subject,
  companyName,
  date,
  body,
  enclosures = [],
}: {
  subject: string
  companyName: string
  date: Date
  body: string
  enclosures?: string[]
}): string =>
  [
    '<!DOCTYPE html>',
    '<html lang="is">',
    '<head>',
    '<meta charset="utf-8" />',
    `<title>${escapeHtml(subject)}</title>`,
    '</head>',
    '<body>',
    '<p class="letter__sender">Jafnréttisstofa</p>',
    `<p class="letter__date">${formatDate(date)}</p>`,
    `<p class="letter__recipient">${escapeHtml(companyName)}</p>`,
    `<div class="letter__body">${body}</div>`,
    enclosures.length > 0
      ? `<p class="letter__enclosures">Fylgiskjöl: ${escapeHtml(
          enclosures.join(', '),
        )}.</p>`
      : '',
    '</body>',
    '</html>',
  ].join('')

/** Print styles for a notice letter. A4, matching the report PDFs' type. */
export const noticeLetterStyles = `
  @page {
    size: A4;
    margin: 24mm 18mm;
  }

  body {
    font-family: -apple-system, 'IBM Plex Sans', Arial, sans-serif;
    color: #00003c;
    font-size: 12px;
    line-height: 1.6;
    margin: 0;
  }

  .letter__sender {
    font-size: 16px;
    font-weight: 600;
    margin: 0 0 24px 0;
  }

  .letter__date {
    margin: 0 0 4px 0;
  }

  .letter__recipient {
    margin: 0 0 32px 0;
  }

  .letter__body h2 {
    font-size: 18px;
    margin: 0 0 16px 0;
  }

  .letter__enclosures {
    margin-top: 32px;
    color: #5a5a72;
  }
`
