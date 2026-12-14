import { PresignUploadResponseDto } from '../import-upload/dto/presign-upload-response.dto'
import type { ReconcileOutcome } from '../notice-issues/dto/notice-issues.dto'
import { CompanyEmailDto } from './dto/company-email.dto'
import {
  CompanyEmailCandidatesDto,
  CompanyEmailCandidatesQueryDto,
} from './dto/company-email-candidates.dto'
import { CompanyEmailPreviewDto } from './dto/company-email-preview.dto'
import { DiscardCompanyEmailAttachmentDto } from './dto/discard-company-email-attachment.dto'
import { PresignCompanyEmailAttachmentDto } from './dto/presign-company-email-attachment.dto'
import { SendCompanyEmailDto } from './dto/send-company-email.dto'
import { SendCompanyEmailResponseDto } from './dto/send-company-email-response.dto'

export interface ICompanyEmailService {
  /**
   * Staging target for one attachment. The client PUTs the file straight to the
   * returned URL, then passes the `key` back with the send.
   */
  presignAttachment(
    dto: PresignCompanyEmailAttachmentDto,
  ): Promise<PresignUploadResponseDto>

  /**
   * Drop a staged attachment the admin removed or cancelled before sending.
   *
   * Only ever for an object never submitted with a batch — once `send` has
   * accepted it, it is the message's only durable copy until
   * `archiveAttachments` runs. Best-effort and idempotent: a key that is already
   * gone is a success.
   */
  discardAttachment(dto: DiscardCompanyEmailAttachmentDto): Promise<void>

  /**
   * The companies the message modal lists, each with what decides whether it
   * can be reached on either channel. Reads nothing the register does not
   * already show the admin.
   */
  candidates(
    dto: CompanyEmailCandidatesQueryDto,
  ): Promise<CompanyEmailCandidatesDto>

  /**
   * Send a message again to one company whose delivery FAILED, once its
   * batch has ended.
   *
   * Every failed address of the company, by the same channel, text and
   * attachments, outside the batch loop: the batch keeps its status and the
   * sender's copy is not sent again. A mailbox retry reuses the batch's
   * delivery key, so One files the letter at most once. Runs after the
   * commit; the outcome lands on the company timeline.
   */
  retryRecipient(
    companyEmailId: string,
    companyId: string,
    actorUserId: string,
  ): Promise<void>

  /**
   * End the batches the resume task will no longer pick up, settling their
   * PENDING rows: FAILED with a "Reyna aftur", or unconfirmed when the send
   * was cut off. Sends nothing. Returns how many were ended.
   */
  endStrandedBatches(): Promise<number>

  /**
   * Settle the PENDING rows an ended batch's own sweep missed, as that
   * sweep would, on FAILED batches not yet marked swept. Sends nothing.
   * Returns how many rows it settled.
   */
  sweepEndedBatches(): Promise<number>

  /**
   * Record unconfirmed, with a timeline entry, the rows of ended batches
   * whose send was cut off (`sendStartedAt` set, outcome never saved) for
   * longer than `COMPANY_EMAIL_STALE_MS`. Sends nothing. Returns how many
   * rows it settled.
   */
  settleUnconfirmedRows(): Promise<number>

  /**
   * Resolve who this message would go to, without writing or sending anything.
   *
   * Runs the identical resolution `send` runs, so the count an admin confirms is
   * the set that will actually be written to.
   */
  preview(dto: SendCompanyEmailDto): Promise<CompanyEmailPreviewDto>

  /**
   * Record the batch and queue it.
   *
   * Returns before anything is delivered: recipients are resolved and persisted
   * inside the request, so the returned counts are truthful, and the sending is
   * handed off after the transaction commits. A register-wide send takes
   * minutes, and holding the request open would report a false failure.
   */
  send(
    dto: SendCompanyEmailDto,
    actorUserId: string,
  ): Promise<SendCompanyEmailResponseDto>

  /** A sent message, read back — backs the company timeline's expansion. */
  getById(id: string): Promise<CompanyEmailDto>

  /**
   * Claim the oldest QUEUED or SENDING batch whose process is gone: no
   * heartbeat for `COMPANY_EMAIL_STALE_MS`, as after a deploy or a crash
   * mid-send, and created within `COMPANY_EMAIL_RESUME_MAX_AGE_MS`. One at a
   * time: a claim is good for the stale window only, so claiming several and
   * resuming them in turn would let the later ones go stale and be claimed
   * again. Conditional, so one caller gets it. Safe to call inside a
   * transaction: the claim is written outside it.
   */
  claimStaleBatch(): Promise<string | null>

  /**
   * Finish a claimed batch: its PENDING rows, under the same delivery keys, so
   * a mailbox letter One already holds is resumed rather than filed again. Call
   * outside any transaction; it runs as long as the batch does. Does nothing
   * when the batch has been settled since it was claimed.
   */
  resumeBatch(companyEmailId: string): Promise<void>

  /**
   * Settles a recipient whose mailbox letter One did not confirm, once a
   * person has checked One and reconciled the delivery: SENT or FAILED, with
   * its timeline entry under that person's name. A recipient no longer
   * unconfirmed is left alone.
   */
  settleReconciledMailbox(
    companyEmailId: string,
    companyId: string,
    outcome: ReconcileOutcome,
    actorUserId: string,
  ): Promise<void>
}

export const ICompanyEmailService = Symbol('ICompanyEmailService')
