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
 * The SKIPPED values are separate states rather than one with a reason
 * string: NO_EMAIL is missing data an admin can go and enter, QUARANTINED is a
 * deliberate halt, MAILBOX_CLOSED is the admin choosing the mailbox for a
 * company it is not open for. Collapsing them would hide one inside another.
 */
export enum CompanyEmailRecipientStatusEnum {
  PENDING = 'PENDING',
  SENT = 'SENT',
  FAILED = 'FAILED',
  SKIPPED_NO_EMAIL = 'SKIPPED_NO_EMAIL',
  SKIPPED_QUARANTINED = 'SKIPPED_QUARANTINED',
  /**
   * The admin chose the mailbox, and it is not open for this company
   * (`ONESYSTEMS_ENABLED` off, or the allowlist leaves it out). Never emailed
   * instead: the admin picked the channel.
   */
  SKIPPED_MAILBOX_CLOSED = 'SKIPPED_MAILBOX_CLOSED',
  /**
   * MAILBOX only: One may hold or have sent the letter, but did not confirm it
   * (the mailbox delivery is UNCERTAIN, interrupted, in progress elsewhere or
   * out of attempts). Never emailed on top, and never to be "fixed" by sending
   * the message again: a new batch is a new delivery key, so it could put a
   * second letter in the mailbox. Check the delivery in One first.
   */
  MAILBOX_UNCONFIRMED = 'MAILBOX_UNCONFIRMED',
  /**
   * EMAIL only: the send started and its outcome was never saved (the
   * process stopped, or the database refused the write), so it may be out.
   * Never sent again by a retry or a resume: if the company did not get
   * it, a new message is the way to reach it.
   */
  EMAIL_UNCONFIRMED = 'EMAIL_UNCONFIRMED',
}

/**
 * How one recipient row is delivered. The admin chooses it for the whole
 * batch; it is never switched per row behind her back.
 *
 *   MAILBOX → the company's island.is mailbox through One, by kennitala, so a
 *             company with no address is reached too. A send One cannot take
 *             is FAILED, never emailed instead.
 *   EMAIL   → SES, to the company's stored address or, for a single-company
 *             send, the addresses the admin typed.
 */
export enum CompanyEmailChannelEnum {
  EMAIL = 'EMAIL',
  MAILBOX = 'MAILBOX',
}
