/**
 * Lifecycle of one custom-email batch.
 *
 *   QUEUED    → recipients resolved and written; nothing sent yet.
 *   SENDING   → the loop is walking the recipient rows.
 *   COMPLETED → the loop finished. Says nothing about delivery — that lives per
 *               recipient, and a batch where every send failed still completes.
 *   FAILED    → the loop itself could not run or aborted.
 *
 * A batch left in SENDING is the signature of a container that restarted
 * mid-send; its PENDING rows are the ones that never went out.
 */
export enum CompanyEmailStatusEnum {
  QUEUED = 'QUEUED',
  SENDING = 'SENDING',
  COMPLETED = 'COMPLETED',
  FAILED = 'FAILED',
}

/**
 * What happened to one company within a batch.
 *
 * The two SKIPPED values are separate states rather than one with a reason
 * string: NO_EMAIL is missing data an admin can go and enter, QUARANTINED is a
 * deliberate halt. Collapsing them would hide the first inside the second.
 */
export enum CompanyEmailRecipientStatusEnum {
  PENDING = 'PENDING',
  SENT = 'SENT',
  FAILED = 'FAILED',
  SKIPPED_NO_EMAIL = 'SKIPPED_NO_EMAIL',
  SKIPPED_QUARANTINED = 'SKIPPED_QUARANTINED',
  /**
   * MAILBOX only: One may hold or have sent the letter, but did not confirm it
   * (the mailbox delivery is UNCERTAIN, interrupted, in progress elsewhere or
   * out of attempts). Never emailed on top, and never to be "fixed" by sending
   * the message again: a new batch is a new delivery key, so it could put a
   * second letter in the mailbox. Check the delivery in One first.
   */
  MAILBOX_UNCONFIRMED = 'MAILBOX_UNCONFIRMED',
}

/**
 * How one recipient row is delivered, decided when the batch is resolved.
 *
 *   MAILBOX → the company's island.is mailbox through One, by kennitala. Used
 *             whenever the mailbox is open for the company (`ONESYSTEMS_ENABLED`
 *             and the allowlist), so a company with no address is reached too.
 *             `email`, when set, is the fallback if One cannot be reached.
 *   EMAIL   → SES, to `email`. The mailbox is not open for the company, or the
 *             admin typed the addresses for a single-company send.
 */
export enum CompanyEmailChannelEnum {
  EMAIL = 'EMAIL',
  MAILBOX = 'MAILBOX',
}
