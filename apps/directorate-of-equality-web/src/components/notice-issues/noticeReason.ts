import { type NoticeIssueRowDto } from '../../gen/fetch/types.gen'
import { noticeIssuesText } from '../../lib/text'

const r = noticeIssuesText.reasons

/** The dispatcher's text for a notice with no address to email. */
const NO_RECIPIENT = 'no usable contact or admin email'

/**
 * The stable part of each reason the notice dispatcher writes to
 * `notice_outbox.last_error`, in the order they are tried. The dispatcher's
 * text names ids and English detail; only the gist is shown.
 */
const REASONS: [RegExp, string | null][] = [
  [new RegExp(`^${NO_RECIPIENT}$`), r.noRecipient],
  [/^send failed$/, r.sendFailed],
  // These say what the status tag already says: a send that may have
  // reached One, or one under way. Nothing to add.
  [/is UNCERTAIN; check One/, null],
  [/was interrupted mid-call/, null],
  [/may have reached One/, null],
  [/is in progress$/, null],
  [/used all its attempts$/, r.attemptsUsed],
  [/^the filing company is quarantined$/, r.quarantined],
  [/^OneSystems is unavailable/, r.oneUnavailable],
  [/no case template or island\.is classification/, r.unconfigured],
  [
    /waits for OneSystems Login|waiting for ONESYSTEMS_ENABLED/,
    r.waitingForOne,
  ],
  [/^mailbox delivery is off$/, r.mailboxOff],
  [/^report not found$/, r.reportNotFound],
  [/^filing company not found$/, r.companyNotFound],
  [/^denial reason not found$/, r.denialReasonNotFound],
]

/** The row's reason in Icelandic, null when there is none worth showing. */
export const noticeReason = (lastError?: string | null): string | null => {
  if (!lastError) return null
  for (const [pattern, text] of REASONS) {
    if (pattern.test(lastError)) return text
  }
  return lastError
}

/** A FAILED notice that had nowhere to go: no email, and no open mailbox. */
export const hasNoRecipient = (row: NoticeIssueRowDto): boolean =>
  row.lastError === NO_RECIPIENT

/** The Tegund column: the notice kind with its report type, or the reminder. */
export const noticeKindLabel = (row: NoticeIssueRowDto): string =>
  (row.reportType &&
    noticeIssuesText.noticeKindLabels[row.kind]?.[row.reportType]) ??
  noticeIssuesText.kindLabels[row.kind] ??
  row.kind
