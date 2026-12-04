/**
 * The reasons the notice dispatcher writes to `notice_outbox.last_error`, and
 * the one place that reads them back. The dispatcher builds every reason
 * here, so `classifyNoticeReason` and the text it reads cannot drift apart:
 * a reworded reason changes both, and the spec builds its inputs from these
 * same functions.
 *
 * The text stays English and technical: it is for logs and SQL. A page shows
 * the code, translated.
 */

export const NOTICE_REASON = {
  noRecipient: 'no usable contact or admin email',
  sendFailed: 'send failed',
  quarantined: 'the filing company is quarantined',
  mailboxOff: 'mailbox delivery is off',
  reportNotFound: 'report not found',
  companyNotFound: 'filing company not found',
  denialReasonNotFound: 'denial reason not found',
  unknownKind: (kind: string) => `unknown kind ${kind}`,
  deliveryUncertain: (deliveryId: string) =>
    `mailbox delivery ${deliveryId} is UNCERTAIN; check One before repeating anything`,
  deliveryInterrupted: (deliveryId: string) =>
    `mailbox delivery ${deliveryId} was interrupted mid-call; check One before repeating anything`,
  deliveryInProgress: (deliveryId: string) =>
    `mailbox delivery ${deliveryId} is in progress`,
  deliveryFiledWaiting: (deliveryId: string) =>
    `mailbox delivery ${deliveryId} has a document in One that is not sent; waiting for ONESYSTEMS_ENABLED`,
  staleButInProgress: (stale: string, deliveryId: string) =>
    `${stale}, but mailbox delivery ${deliveryId} is in progress`,
  staleButMayHaveReachedOne: (stale: string, deliveryId: string) =>
    `${stale}, but mailbox delivery ${deliveryId} may have reached One; check One`,
  oneUnavailable: (detail: string) =>
    `OneSystems is unavailable (${detail}); waiting for Login to succeed`,
  kindUnconfigured: (kind: string) =>
    `mailbox kind ${kind} has no case template or island.is classification; waiting for them in mailbox-delivery.kinds.ts`,
  deliveryWaitsForLogin: (deliveryId: string) =>
    `mailbox delivery ${deliveryId} waits for OneSystems Login to succeed`,
  deliveryUnconfigured: (deliveryId: string) =>
    `mailbox delivery ${deliveryId} already reached One but its kind has no case template or island.is classification; waiting for them in mailbox-delivery.kinds.ts`,
  deliveryAttemptsUsed: (deliveryId: string) =>
    `mailbox delivery ${deliveryId} used all its attempts`,
  notOwed: (status: string, kind: string) =>
    `report is ${status}; a ${kind} notice is no longer owed`,
} as const

/** What a reason means, for a page. */
export enum NoticeReasonEnum {
  /** No address to email, and the mailbox not open: nowhere to send it. */
  NO_RECIPIENT = 'NO_RECIPIENT',
  /** The email kept failing. */
  SEND_FAILED = 'SEND_FAILED',
  /** Its mailbox delivery may have reached One: check One. */
  MAILBOX_UNCERTAIN = 'MAILBOX_UNCERTAIN',
  /** Its mailbox delivery is mid-call. */
  MAILBOX_IN_PROGRESS = 'MAILBOX_IN_PROGRESS',
  /** Its mailbox delivery used all its attempts. */
  MAILBOX_ATTEMPTS_USED = 'MAILBOX_ATTEMPTS_USED',
  /** A receipt, which goes only to the mailbox, while it is closed. */
  MAILBOX_OFF = 'MAILBOX_OFF',
  /** Filed in One, or past it, and waiting for One to be reachable or on. */
  WAITING_FOR_ONE = 'WAITING_FOR_ONE',
  /** One cannot be reached. */
  ONE_UNAVAILABLE = 'ONE_UNAVAILABLE',
  /** The kind has no case template or island.is classification yet. */
  KIND_UNCONFIGURED = 'KIND_UNCONFIGURED',
  QUARANTINED = 'QUARANTINED',
  REPORT_NOT_FOUND = 'REPORT_NOT_FOUND',
  COMPANY_NOT_FOUND = 'COMPANY_NOT_FOUND',
  DENIAL_REASON_NOT_FOUND = 'DENIAL_REASON_NOT_FOUND',
  UNKNOWN_KIND = 'UNKNOWN_KIND',
  NOT_OWED = 'NOT_OWED',
  /**
   * No longer owed, but its delivery may have reached One (a document filed,
   * or a call in doubt). Sending it is not wanted; a person checks whether
   * One sent it.
   */
  NOT_OWED_IN_ONE = 'NOT_OWED_IN_ONE',
  /** Text this module did not write: an old row, or a hand edit. */
  OTHER = 'OTHER',
}

const ID = '[^ ]+'
const ANY = '.+'

/**
 * Each builder's text as a pattern, its arguments as wildcards, keyed by the
 * builder so none can be left out. Tried in this order: the stale ones first,
 * since they end in another reason's words.
 */
const PATTERNS = {
  staleButInProgress: [
    pattern(NOTICE_REASON.staleButInProgress(ANY, ID)),
    NoticeReasonEnum.MAILBOX_IN_PROGRESS,
  ],
  staleButMayHaveReachedOne: [
    pattern(NOTICE_REASON.staleButMayHaveReachedOne(ANY, ID)),
    NoticeReasonEnum.NOT_OWED_IN_ONE,
  ],
  noRecipient: [
    exact(NOTICE_REASON.noRecipient),
    NoticeReasonEnum.NO_RECIPIENT,
  ],
  sendFailed: [exact(NOTICE_REASON.sendFailed), NoticeReasonEnum.SEND_FAILED],
  quarantined: [exact(NOTICE_REASON.quarantined), NoticeReasonEnum.QUARANTINED],
  mailboxOff: [exact(NOTICE_REASON.mailboxOff), NoticeReasonEnum.MAILBOX_OFF],
  reportNotFound: [
    exact(NOTICE_REASON.reportNotFound),
    NoticeReasonEnum.REPORT_NOT_FOUND,
  ],
  companyNotFound: [
    exact(NOTICE_REASON.companyNotFound),
    NoticeReasonEnum.COMPANY_NOT_FOUND,
  ],
  denialReasonNotFound: [
    exact(NOTICE_REASON.denialReasonNotFound),
    NoticeReasonEnum.DENIAL_REASON_NOT_FOUND,
  ],
  deliveryUncertain: [
    pattern(NOTICE_REASON.deliveryUncertain(ID)),
    NoticeReasonEnum.MAILBOX_UNCERTAIN,
  ],
  deliveryInterrupted: [
    pattern(NOTICE_REASON.deliveryInterrupted(ID)),
    NoticeReasonEnum.MAILBOX_UNCERTAIN,
  ],
  deliveryInProgress: [
    pattern(NOTICE_REASON.deliveryInProgress(ID)),
    NoticeReasonEnum.MAILBOX_IN_PROGRESS,
  ],
  deliveryAttemptsUsed: [
    pattern(NOTICE_REASON.deliveryAttemptsUsed(ID)),
    NoticeReasonEnum.MAILBOX_ATTEMPTS_USED,
  ],
  deliveryFiledWaiting: [
    pattern(NOTICE_REASON.deliveryFiledWaiting(ID)),
    NoticeReasonEnum.WAITING_FOR_ONE,
  ],
  deliveryWaitsForLogin: [
    pattern(NOTICE_REASON.deliveryWaitsForLogin(ID)),
    NoticeReasonEnum.WAITING_FOR_ONE,
  ],
  deliveryUnconfigured: [
    pattern(NOTICE_REASON.deliveryUnconfigured(ID)),
    NoticeReasonEnum.KIND_UNCONFIGURED,
  ],
  kindUnconfigured: [
    pattern(NOTICE_REASON.kindUnconfigured(ID)),
    NoticeReasonEnum.KIND_UNCONFIGURED,
  ],
  oneUnavailable: [
    pattern(NOTICE_REASON.oneUnavailable(ANY)),
    NoticeReasonEnum.ONE_UNAVAILABLE,
  ],
  unknownKind: [
    pattern(NOTICE_REASON.unknownKind(ID)),
    NoticeReasonEnum.UNKNOWN_KIND,
  ],
  notOwed: [pattern(NOTICE_REASON.notOwed(ID, ID)), NoticeReasonEnum.NOT_OWED],
} satisfies Record<keyof typeof NOTICE_REASON, [RegExp, NoticeReasonEnum]>

/**
 * Wordings the dispatcher used before and no longer writes. FAILED rows keep
 * their `last_error`, so a reworded builder adds its old text here rather
 * than turning stored rows into OTHER. Literal, since no builder makes them.
 */
const LEGACY_PATTERNS: [RegExp, NoticeReasonEnum][] = [
  // Before #1658 added the island.is classification.
  [
    /^mailbox kind [^ ]+ has no case template; waiting for it in mailbox-delivery\.kinds\.ts$/,
    NoticeReasonEnum.KIND_UNCONFIGURED,
  ],
  [
    /^mailbox delivery [^ ]+ already reached One but its kind has no case template; waiting for it in mailbox-delivery\.kinds\.ts$/,
    NoticeReasonEnum.KIND_UNCONFIGURED,
  ],
]

/** The code for a `last_error` the dispatcher wrote; null for none. */
export function classifyNoticeReason(
  lastError: string | null | undefined,
): NoticeReasonEnum | null {
  if (!lastError) return null
  for (const [regex, code] of [
    ...Object.values(PATTERNS),
    ...LEGACY_PATTERNS,
  ]) {
    if (regex.test(lastError)) return code
  }
  return NoticeReasonEnum.OTHER
}

/** Reasons from the mailbox path: the letter went, or goes, through One. */
export const MAILBOX_REASONS: ReadonlySet<NoticeReasonEnum> = new Set([
  NoticeReasonEnum.MAILBOX_UNCERTAIN,
  NoticeReasonEnum.MAILBOX_IN_PROGRESS,
  NoticeReasonEnum.MAILBOX_ATTEMPTS_USED,
  NoticeReasonEnum.MAILBOX_OFF,
  NoticeReasonEnum.WAITING_FOR_ONE,
  NoticeReasonEnum.ONE_UNAVAILABLE,
  NoticeReasonEnum.KIND_UNCONFIGURED,
  NoticeReasonEnum.NOT_OWED_IN_ONE,
])

function escape(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function exact(text: string): RegExp {
  return new RegExp(`^${escape(text)}$`)
}

/** A builder's output with its wildcard arguments left as regex. */
function pattern(built: string): RegExp {
  const escaped = escape(built)
    .split(escape(ID))
    .join(ID)
    .split(escape(ANY))
    .join(ANY)
  return new RegExp(`^${escaped}$`)
}
