import type { MailboxAllowlist } from '../config/lib/mailbox-allowlist'
import {
  MailboxDeliveryKindEnum,
  MailboxDeliveryStatusEnum,
  MailboxDeliveryStepEnum,
} from './models/mailbox-delivery.enums'

/**
 * Whether the island.is mailbox is switched on for this environment. The one
 * reading of `ONESYSTEMS_ENABLED`. It is not enough on its own: a company must
 * also be on the mailbox allowlist (`IMailboxDeliveryService.isMailboxOpenFor`).
 */
export const isMailboxDeliveryEnabled = (): boolean =>
  process.env.ONESYSTEMS_ENABLED === 'true'

export interface DeliverToMailboxInput {
  /**
   * One per company per notice per period: build it with
   * `buildMailboxDeliveryIdempotencyKey`. A repeat call with the same key
   * resumes the same delivery instead of starting a second one. A key that
   * is not exactly what `buildMailboxDeliveryIdempotencyKey` returns for this
   * call's own `kind` and company is refused with a throw before anything is
   * written, even while delivery is switched off. A key that merely starts
   * with the right prefix, such as `${prefix}salary-20270301` with a
   * lower-case discriminator, is refused too.
   *
   * This key is the only guard against a duplicate send. Never mint a new one
   * to "retry" an UNCERTAIN delivery: that starts a second delivery of a notice
   * that may already be in the mailbox (see the module README).
   */
  idempotencyKey: string
  kind: MailboxDeliveryKindEnum
  companyId: string
  /** The document's title in One and in the mailbox. */
  subject: string
  /**
   * Renders the PDF. Called only when a document still has to be created in
   * One, so a resume past CreateDocument never renders.
   */
  pdf: () => Promise<Buffer>
  /** CreateDocument `CreateDate`. Defaults to now in One. */
  createDate?: Date
}

/**
 * - `DISABLED`: `ONESYSTEMS_ENABLED` is not `'true'`. Nothing was written,
 *   rendered or sent. The key is checked first, so a malformed key throws
 *   rather than returning DISABLED.
 * - `UNCONFIGURED`: `kind` has no case template, or no valid island.is
 *   Category/Type, in `mailbox-delivery.kinds.ts`
 *   (`isKindConfigured`), and no delivery with this key has reached One.
 *   Nothing was written, rendered or sent, and it is logged at error. Not a
 *   failure of this delivery: the notice dispatcher holds the notice,
 *   uncounted, until the template is set, and the reminder task emails the
 *   reminder instead, so switching the flag on before the templates are
 *   confirmed loses nothing. doe-api logs every unconfigured kind at boot and
 *   names them in its daily mailbox alert while the flag is on. When the
 *   kind has no template but its delivery already reached One (the template
 *   was unset by a rollback), the row answers as it stands instead: `SENT`,
 *   `UNCERTAIN`, `IN_PROGRESS` under a live lease, or `skipped:
 *   'UNCONFIGURED'` when it holds a filed document or an in-flight marker.
 * - `QUARANTINED`: the company is quarantined (`company.quarantined`), which
 *   halts every outbound touchpoint. Nothing was written, rendered or sent,
 *   and a delivery already under way is left where it stopped. Call again
 *   with the same key once the quarantine is lifted.
 * - `SENT`: One confirmed the send. `alreadySent` is true when an earlier call
 *   had done it and this one made no call to One. `islandIsDocumentId` is null
 *   when One confirmed the send without a `DocumentId`.
 * - `UNCERTAIN`: whether CreateDocument filed the document is unknown (an
 *   earlier call, a crash mid-CreateDocument found just now, or a late reply
 *   saved into a row already UNCERTAIN), or the row went UNCERTAIN at the
 *   send before 26 Nov 2026. Needs a person to check One before anything is
 *   repeated; see the module README. A failed or interrupted send is never
 *   UNCERTAIN now: it is retried.
 * - `IN_PROGRESS`: another worker holds the delivery's lease, or its call
 *   finished while this one was claiming the row. Nothing was sent by this
 *   call; the next call resumes from the saved ids.
 * - `skipped` set: this call made no call to One, and `status` is the row's
 *   own (`FAILED`, or the forward state it stopped at). The reasons:
 *   - `ATTEMPTS_EXHAUSTED`: the row has been claimed
 *     `MAILBOX_DELIVERY_MAX_ATTEMPTS` times without being sent. Nothing
 *     retries it until a person fixes the cause and resets `attempts` (see
 *     the module README). Logged as an error on every call.
 *   - `UNCONFIGURED`: the kind has no case template or island.is
 *     classification, but the row already
 *     holds a filed document or an in-flight marker, so One may hold or have
 *     sent the notice. Not claimed and not counted; it resumes once the
 *     template is back. Never send the notice another way on this answer.
 *     Logged at warn.
 *
 * A failure during this call is not a result: it is recorded on the row
 * (FAILED or UNCERTAIN) and the error is rethrown.
 */
export type DeliverToMailboxResult =
  | { status: 'DISABLED' }
  | { status: 'UNCONFIGURED'; kind: MailboxDeliveryKindEnum }
  | { status: 'QUARANTINED' }
  /**
   * One cannot be reached at all: Login fails, or the client is not
   * configured. Nothing was written or claimed for this notice, so no
   * attempt was spent, and a delivery whose Login failed mid-run got its
   * attempt back. Only when no delivery with this key reached One, so a
   * caller may send it another way; otherwise the row answers as it stands,
   * with `skipped: 'UNAVAILABLE'` when unsettled. `reason` is safe to log
   * (operation, reason, HTTP status).
   */
  | { status: 'UNAVAILABLE'; reason: string }
  | {
      status: 'SENT'
      deliveryId: string
      islandIsDocumentId: string | null
      sentAt: Date | null
      alreadySent: boolean
    }
  | { status: 'UNCERTAIN'; deliveryId: string }
  | { status: 'IN_PROGRESS'; deliveryId: string }
  | {
      status: MailboxDeliveryUnsettledStatus
      deliveryId: string
      attempts: number
      skipped: MailboxDeliverySkipReason
    }

/** Why a delivery was left alone without a call to One. */
export type MailboxDeliverySkipReason =
  | 'ATTEMPTS_EXHAUSTED'
  | 'UNCONFIGURED'
  | 'UNAVAILABLE'

/** A row status that still has work left: neither SENT nor UNCERTAIN. */
export type MailboxDeliveryUnsettledStatus = Exclude<
  MailboxDeliveryStatusEnum,
  MailboxDeliveryStatusEnum.SENT | MailboxDeliveryStatusEnum.UNCERTAIN
>

/** What a caller without the flag needs to know about an existing delivery. */
export type MailboxDeliveryState = {
  deliveryId: string
  status: MailboxDeliveryStatusEnum
  /** One holds the document: `one_document_item_id` is saved. */
  documentFiled: boolean
  /** One confirmed the send: `sent_at` is saved. */
  sent: boolean
  /**
   * A CreateDocument marker is still set and its lease has lapsed: the
   * process died mid-call, so whether One filed the document is unknown, as
   * for UNCERTAIN. The next claim would mark it UNCERTAIN. A lapsed send
   * marker is not interrupted: the next claim sends again.
   */
  interrupted: boolean
  /** A worker holds a live lease on it and may be calling One right now. */
  inProgress: boolean
  /**
   * Claimed `MAILBOX_DELIVERY_MAX_ATTEMPTS` times without being sent, and no
   * call is under way: nothing retries it until a person re-arms it.
   */
  exhausted: boolean
}

/**
 * Why a delivery needs a person:
 * - `UNCERTAIN`: whether One acted is unknown. Reconcile it against One.
 * - `INTERRUPTED`: a CreateDocument marker is still set and its lease has
 *   lapsed, so the process died mid-call. The next call with its key marks it
 *   UNCERTAIN; an outbox row that has already given up never makes that call.
 * - `ATTEMPTS_EXHAUSTED`: claimed `MAILBOX_DELIVERY_MAX_ATTEMPTS` times
 *   without being sent. Fix the cause and re-arm it.
 */
export type StuckMailboxDeliveryReason =
  | 'UNCERTAIN'
  | 'INTERRUPTED'
  | 'ATTEMPTS_EXHAUSTED'

/** Ids and counts only: nothing personal, so it can go in a log line. */
export type StuckMailboxDelivery = {
  deliveryId: string
  kind: MailboxDeliveryKindEnum
  companyId: string
  reason: StuckMailboxDeliveryReason
  attempts: number
  lastAttemptAt: Date | null
}

/**
 * Delivers a notice to a company's island.is Stafrænt pósthólf through One:
 * CreateCase, CreateDocument, SendDocToIslandIs.
 *
 * Resumable and safe to call again with the same `idempotencyKey`: each id One
 * returns is logged and saved as it arrives, and a repeat skips every step
 * whose result is saved. State is written outside any ambient transaction, so
 * a caller's rollback cannot erase a record of something One has already done.
 * Because of that the company must already be committed: call it from a cron
 * or after commit, not inside the transaction that created the company.
 *
 * Callers must deliver SEQUENTIALLY: await one delivery before starting the
 * next. Every state write takes its own pool connection (`transaction: null`)
 * and returns it at once, so one delivery holds at most one connection at a
 * time. Calling it while holding a transaction, such as the repo's cron lock
 * (`pg_try_advisory_xact_lock` inside `sequelize.transaction()`), is allowed:
 * it costs one extra pool connection (two in use, of `max: 5`), and none of
 * these writes is part of that transaction or rolled back with it. Deliveries
 * running in parallel each take one more, and can exhaust the pool.
 *
 * Gated by `ONESYSTEMS_ENABLED`: the OneSystems client itself is not, so this
 * service is where the kill switch lives.
 *
 * CreateCase is repeated after any failure: One finds-or-creates the case
 * (OneSystems, 29 Sep 2026). A case id that loses the race to be saved is
 * logged.
 */
export interface IMailboxDeliveryService {
  deliverToMailbox(
    input: DeliverToMailboxInput,
  ): Promise<DeliverToMailboxResult>

  /**
   * The delivery holding `idempotencyKey`, or null. Reads only, and works
   * whatever `ONESYSTEMS_ENABLED` says: a caller falling back to email uses
   * it to avoid sending a notice One has already filed or sent.
   */
  findDelivery(idempotencyKey: string): Promise<MailboxDeliveryState | null>

  /**
   * A fresh Login to One, for a person checking the connection: nothing else
   * is sent. The API runs it whatever `ONESYSTEMS_ENABLED` says; the
   * Kerfisstillingar page offers it only where the flag is on. A success ends
   * the Login backoff; a failure starts it, as a delivery's would. A failure
   * is answered again for `CHECK_RETRY_AFTER_MS` without a Login, with the
   * time of the real one in `checkedAt`. `reason` is loggable (operation,
   * reason, HTTP status).
   */
  checkConnection(): Promise<{
    ok: boolean
    reason: string | null
    checkedAt: Date
  }>

  /**
   * The deliveries a person must act on (see `StuckMailboxDeliveryReason`),
   * oldest attempt first, at most `limit`. Reads only, whatever
   * `ONESYSTEMS_ENABLED` says: rows left from before the flag went off still
   * need a person.
   */
  findStuckDeliveries(
    limit: number,
    /** Only these kinds, filtered in the query so `limit` applies to them. */
    kinds?: MailboxDeliveryKindEnum[],
  ): Promise<StuckMailboxDelivery[]>

  /**
   * How many deliveries need a person, by reason, over every row rather than
   * the `limit` that `findStuckDeliveries` names.
   */
  countStuckDeliveries(
    /** Only these kinds. */
    kinds?: MailboxDeliveryKindEnum[],
  ): Promise<Record<StuckMailboxDeliveryReason, number>>

  /**
   * The README's "Exhausted rows" re-arm: `attempts` back to 0, nothing else
   * touched, so the next call with the key resumes from the saved ids. Only
   * while the row is still exhausted (`STUCK_WHERE.ATTEMPTS_EXHAUSTED`, no
   * live lease on Postgres's clock) and in the status it was read in. False
   * when it has moved since.
   */
  rearmExhausted(
    id: string,
    readStatus: MailboxDeliveryStatusEnum,
    note: string,
  ): Promise<boolean>

  /**
   * The README's "Reconciling an UNCERTAIN row", for an UNCERTAIN or
   * interrupted row, or an exhausted one holding a filed document, that a
   * person has checked against One: SENT records it as sent; NOT_SENT lets it
   * go again with its attempts back, from `documentItemId` when One holds the
   * document. A resend of a document that did reach the mailbox is answered
   * as already sent; if that answer is not recognised, the row ends exhausted
   * again and a person settles it SENT. Only while the row still
   * holds what it was read with (`read`) and no lease is live. `note` is the
   * audit text for `last_error`. False when it has moved since.
   */
  settleUncertain(
    id: string,
    read: SettleUncertainRead,
    outcome: 'SENT' | 'NOT_SENT',
    documentItemId: string | null,
    note: string,
  ): Promise<boolean>

  /**
   * The `onesystems_mailbox_allowlist` config row, parsed. A missing or
   * malformed row reads as nobody. Read it once per batch and test each
   * company with `mailboxAllowlistAllows`.
   */
  mailboxAllowlist(): Promise<MailboxAllowlist>

  /**
   * Whether a notice to this company goes to the mailbox: `ONESYSTEMS_ENABLED`
   * is on and the allowlist names the company. When false, a caller with an
   * email fallback uses it, exactly as with the flag off.
   */
  isMailboxOpenFor(companyId: string): Promise<boolean>

  /**
   * The rule `isMailboxOpenFor` applies, read once for testing many companies
   * by kennitala. For a page listing many rows; never returns a kennitala.
   */
  mailboxOpenTest(): Promise<MailboxOpenTest>

  /**
   * The kinds in use (`MAILBOX_DELIVERY_KINDS_IN_USE`) with no case template
   * or island.is classification (`isKindConfigured`).
   * Each answers `UNCONFIGURED` while the flag is on.
   */
  unconfiguredKinds(): MailboxDeliveryKindEnum[]
}

// Token for DI, based on https://stackoverflow.com/a/70088972
/** What `settleUncertain` was decided on, re-checked by the write. */
/**
 * Whether the mailbox is open, read once. `everyone` answers for every
 * company when it does not depend on which (the flag off or `none`: false;
 * `*`: true), and is null when it does; `allows` tests one kennitala.
 */
export type MailboxOpenTest = {
  everyone: boolean | null
  allows: (nationalId: string | null | undefined) => boolean
}

export type SettleUncertainRead = {
  status: MailboxDeliveryStatusEnum
  inFlightStep: MailboxDeliveryStepEnum | null
  oneDocumentItemId: string | null
  sentAt: Date | null
}

export const IMailboxDeliveryService = Symbol('IMailboxDeliveryService')
