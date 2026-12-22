/**
 * Which notice a delivery carries. Each kind maps to its own One case type,
 * document classification and island.is category in `mailbox-delivery.kinds.ts`.
 *
 * Mirrors `mailbox_delivery_kind_enum`. A new kind needs an
 * `ALTER TYPE ... ADD VALUE` migration. Since PostgreSQL 12 that may run inside
 * a transaction (as `m-20260511-add-unassigned-event-type.js` does), but the new
 * value cannot be used in the same transaction, so nothing in that migration
 * may insert or compare against it.
 */
export enum MailboxDeliveryKindEnum {
  OVERDUE_NOTICE = 'OVERDUE_NOTICE',
  FINES_PRECURSOR = 'FINES_PRECURSOR',
  SALARY_REPORT_SUBMITTED = 'SALARY_REPORT_SUBMITTED',
  EQUALITY_REPORT_SUBMITTED = 'EQUALITY_REPORT_SUBMITTED',
  SALARY_REPORT_APPROVED = 'SALARY_REPORT_APPROVED',
  EQUALITY_REPORT_APPROVED = 'EQUALITY_REPORT_APPROVED',
  SALARY_REPORT_DENIED = 'SALARY_REPORT_DENIED',
  EQUALITY_REPORT_DENIED = 'EQUALITY_REPORT_DENIED',
  SALARY_REPORT_DEADLINE_REMINDER = 'SALARY_REPORT_DEADLINE_REMINDER',
  EQUALITY_REPORT_DEADLINE_REMINDER = 'EQUALITY_REPORT_DEADLINE_REMINDER',
  /**
   * A free-text message an admin sent from the company register before the
   * message case templates (21 Dec 2026). No new batch uses it; a resumed
   * batch from before then still writes it, so its delivery keys stay the same.
   */
  COMPANY_MESSAGE = 'COMPANY_MESSAGE',
  /** A free-text message from the company register about salary reporting. */
  COMPANY_MESSAGE_SALARY = 'COMPANY_MESSAGE_SALARY',
  /** A free-text message from the company register about the equality plan. */
  COMPANY_MESSAGE_EQUALITY = 'COMPANY_MESSAGE_EQUALITY',
}

/**
 * The kinds that carry a free-text message from the company register. Its
 * key's discriminator is the company-email batch id.
 */
const COMPANY_MESSAGE_KINDS: readonly MailboxDeliveryKindEnum[] = [
  MailboxDeliveryKindEnum.COMPANY_MESSAGE,
  MailboxDeliveryKindEnum.COMPANY_MESSAGE_SALARY,
  MailboxDeliveryKindEnum.COMPANY_MESSAGE_EQUALITY,
]

export function isCompanyMessageKind(kind: MailboxDeliveryKindEnum): boolean {
  return COMPANY_MESSAGE_KINDS.includes(kind)
}

/**
 * How far one delivery has got through One.
 *
 *   PENDING          → row written, nothing sent to One yet.
 *   CASE_CREATED     → One has a case for the company (`one_case_item_id` set).
 *   DOCUMENT_CREATED → the PDF is filed under that case (`one_document_item_id`).
 *   SENT             → One confirmed the send to island.is (`sent_at` set;
 *                      `island_is_document_id` too, unless One confirmed
 *                      without a `DocumentId`).
 *   FAILED           → the failed call is safe to retry: One clearly
 *                      rejected it, or it was SendDocToIslandIs, which is
 *                      safe to repeat with the same document (a repeat is
 *                      answered as already in the mailbox).
 *   UNCERTAIN        → CreateDocument's outcome is unknown: a timeout, a 5xx,
 *                      a `Success: false`, a success with no usable id, or a
 *                      crash mid-call. Never retried automatically, because
 *                      repeating CreateDocument could file a second copy. No
 *                      code path leaves it; a person reconciles it (see the
 *                      module README). Rows from before 26 Nov 2026 may be
 *                      UNCERTAIN at the send as well.
 *
 * Resume is driven by which ids are saved (and `sent_at`), not by this column:
 * a FAILED row that already has `one_document_item_id` resumes at the send.
 * The CHECK constraints only guarantee that a forward status never outruns its
 * ids.
 */
export enum MailboxDeliveryStatusEnum {
  PENDING = 'PENDING',
  CASE_CREATED = 'CASE_CREATED',
  DOCUMENT_CREATED = 'DOCUMENT_CREATED',
  SENT = 'SENT',
  FAILED = 'FAILED',
  UNCERTAIN = 'UNCERTAIN',
}

/**
 * The document call a delivery is in the middle of, written just before the
 * call and cleared once its outcome is recorded. Still set when the row is
 * next claimed means the process died mid-call: a CreateDocument marker makes
 * the row UNCERTAIN, a send marker is cleared and the send made again.
 *
 * CreateCase has no marker: One finds-or-creates the case, so repeating it is
 * safe.
 */
export enum MailboxDeliveryStepEnum {
  CREATE_DOCUMENT = 'CREATE_DOCUMENT',
  SEND_DOC_TO_ISLAND_IS = 'SEND_DOC_TO_ISLAND_IS',
}
