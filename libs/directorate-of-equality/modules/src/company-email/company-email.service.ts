import { getNamespace } from 'cls-hooked'
import { Op, Transaction } from 'sequelize'

import {
  BadRequestException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
} from '@nestjs/common'
import { InjectModel } from '@nestjs/sequelize'

import { CLS_NAMESPACE } from '@dmr.is/constants'
import { Logger, LOGGER_PROVIDER } from '@dmr.is/logging'
import { IAWSService } from '@dmr.is/shared-modules'
import { simpleSanitize } from '@dmr.is/utils-server/cleanLegacyHtml'

import {
  CompanyMailRecipient,
  GetCompaniesQueryDto,
  ICompanyService,
} from '../company/company.service.interface'
import { CompanyStatusEnum } from '../company/models/company.enums'
import { CompanyModel } from '../company/models/company.model'
import {
  CompanyCustomEmailEventType,
  CompanyEventTypeEnum,
} from '../company/models/company-event.model'
import { ICompanyEventService } from '../company-event/company-event.service.interface'
import { PresignUploadResponseDto } from '../import-upload/dto/presign-upload-response.dto'
import {
  IImportUploadService,
  ImportUploadBoundary,
} from '../import-upload/import-upload.service.interface'
import { IDoeMailService } from '../mail/doe-mail.service.interface'
import { looksLikeOneAddress } from '../mail/recipient'
import { buildMailboxDeliveryIdempotencyKey } from '../mailbox-delivery/mailbox-delivery.idempotency-key'
import { MAILBOX_DELIVERY_SLOWEST_CALL_MS } from '../mailbox-delivery/mailbox-delivery.service'
import {
  DeliverToMailboxResult,
  IMailboxDeliveryService,
  MailboxDeliveryState,
} from '../mailbox-delivery/mailbox-delivery.service.interface'
import {
  MailboxDeliveryKindEnum,
  MailboxDeliveryStatusEnum,
} from '../mailbox-delivery/models/mailbox-delivery.enums'
import type { ReconcileOutcome } from '../notice-issues/dto/notice-issues.dto'
import {
  buildCompanyMessageLetter,
  noticeLetterStyles,
} from '../notice-letter/notice-letter.template'
import { IPdfRenderService } from '../pdf-render/pdf-render.service.interface'
import { mergePdfs } from '../report-pdf/lib/merge'
import { UserModel } from '../user/models/user.model'
import {
  CompanyEmailAttachmentDto,
  CompanyEmailDto,
} from './dto/company-email.dto'
import {
  CompanyEmailCandidatesDto,
  CompanyEmailCandidatesQueryDto,
} from './dto/company-email-candidates.dto'
import { CompanyEmailPreviewDto } from './dto/company-email-preview.dto'
import { DiscardCompanyEmailAttachmentDto } from './dto/discard-company-email-attachment.dto'
import { PresignCompanyEmailAttachmentDto } from './dto/presign-company-email-attachment.dto'
import {
  MAX_ATTACHMENTS,
  MAX_RECIPIENT_EMAILS,
  SendCompanyEmailDto,
} from './dto/send-company-email.dto'
import { SendCompanyEmailResponseDto } from './dto/send-company-email-response.dto'
import {
  CompanyEmailChannelEnum,
  CompanyEmailRecipientStatusEnum,
  CompanyEmailStatusEnum,
} from './models/company-email.enums'
import { CompanyEmailModel } from './models/company-email.model'
import { CompanyEmailAttachmentModel } from './models/company-email-attachment.model'
import { CompanyEmailRecipientModel } from './models/company-email-recipient.model'
import { COMPANY_EMAIL_RESUME_TICK_MS } from './company-email.constants'
import { companyEmailMessages } from './company-email.messages'
import { ICompanyEmailService } from './company-email.service.interface'

const LOGGING_CONTEXT = 'CompanyEmailService'

const ONE_MB = 1024 * 1024

/**
 * SES rejects a message over 10MB after MIME encoding, and base64 inflates by
 * ~33%, so 5MB of raw files leaves room for the body and headers.
 */
const MAX_ATTACHMENT_TOTAL_BYTES = ONE_MB * 5

/** Per-file cap, so one oversized file is rejected on its own terms. */
const MAX_SINGLE_ATTACHMENT_BYTES = MAX_ATTACHMENT_TOTAL_BYTES

/**
 * How long a QUEUED or SENDING batch may go without a heartbeat before the
 * resume task treats its process as gone. The heartbeat is written per row,
 * and one mailbox row is at worst three calls to One at their slowest (about
 * 13 minutes with today's timeouts, from `MAILBOX_DELIVERY_SLOWEST_CALL_MS`)
 * plus the render and merge. Doubled, so a slow row is never taken over by a
 * second process while the first is still on it.
 */
export const COMPANY_EMAIL_STALE_MS =
  2 * (3 * MAILBOX_DELIVERY_SLOWEST_CALL_MS + 5 * 60 * 1000)

/**
 * The oldest batch the resume task will finish. A batch stranded longer than
 * this, including any left in SENDING before the task existed, is not sent
 * late on its own: a person decides. Its staged attachments may also be gone.
 */
export const COMPANY_EMAIL_RESUME_MAX_AGE_MS = 24 * 60 * 60 * 1000

/** Durable home for sent attachments — the bucket approval-mail PDFs go to. */
const archiveBucket = (): string | undefined =>
  process.env.AWS_DOE_COMPANY_FILES_BUCKET?.trim() || undefined

/** How the recipient's own status maps onto the event written to its timeline. */
const EVENT_FOR_STATUS: Record<
  CompanyEmailRecipientStatusEnum,
  CompanyCustomEmailEventType | null
> = {
  [CompanyEmailRecipientStatusEnum.SENT]:
    CompanyEventTypeEnum.CUSTOM_EMAIL_SENT,
  [CompanyEmailRecipientStatusEnum.FAILED]:
    CompanyEventTypeEnum.CUSTOM_EMAIL_FAILED,
  [CompanyEmailRecipientStatusEnum.SKIPPED_NO_EMAIL]:
    CompanyEventTypeEnum.CUSTOM_EMAIL_SKIPPED,
  [CompanyEmailRecipientStatusEnum.SKIPPED_QUARANTINED]:
    CompanyEventTypeEnum.CUSTOM_EMAIL_SKIPPED,
  [CompanyEmailRecipientStatusEnum.SKIPPED_MAILBOX_CLOSED]:
    CompanyEventTypeEnum.CUSTOM_EMAIL_SKIPPED,
  // Its own entry, not a failure: One may have filed and sent the letter, and
  // a "did not arrive" title would invite a resend that duplicates it.
  [CompanyEmailRecipientStatusEnum.MAILBOX_UNCONFIRMED]:
    CompanyEventTypeEnum.CUSTOM_EMAIL_UNCONFIRMED,
  [CompanyEmailRecipientStatusEnum.EMAIL_UNCONFIRMED]:
    CompanyEventTypeEnum.CUSTOM_EMAIL_UNCONFIRMED,
  // Nothing has happened yet, so there is nothing to record.
  [CompanyEmailRecipientStatusEnum.PENDING]: null,
}

/** Detail appended to the timeline entry for the skip outcomes. */
const SKIP_DETAIL: Partial<Record<CompanyEmailRecipientStatusEnum, string>> = {
  [CompanyEmailRecipientStatusEnum.SKIPPED_NO_EMAIL]: 'ekkert netfang skráð',
  [CompanyEmailRecipientStatusEnum.SKIPPED_QUARANTINED]: 'fyrirtæki í sóttkví',
  [CompanyEmailRecipientStatusEnum.SKIPPED_MAILBOX_CLOSED]:
    'stafrænt pósthólf ekki opið fyrir fyrirtækið',
}

const UNKNOWN_FAILURE_DETAIL = 'óþekkt villa hjá póstþjónustu'

/**
 * The same, for a failed send — classified from the transport's own message.
 *
 * The raw text is an SES or nodemailer string: it names AWS error codes, regions
 * and verified identities, and it is written for whoever reads the log. It stays
 * on the recipient row and in the log; the timeline gets one of these instead,
 * in the same register as `SKIP_DETAIL`.
 *
 * First match wins, so the order is the specificity order. Anything unmatched
 * falls through to `UNKNOWN_FAILURE_DETAIL` rather than being echoed.
 */
const FAILURE_DETAIL_PATTERNS: [RegExp, string][] = [
  [
    /not verified|invalid domain|missing '@'|invalidparameter|not a single valid address|mailbox unavailable|user unknown|does not exist|no such user/i,
    'netfangið var ekki samþykkt',
  ],
  [
    /throttl|maximum sending rate|quota exceeded|too many requests|sending .*(paused|disabled)/i,
    'sendingarkvóti fullnýttur',
  ],
  [
    /too large|message length|size exceeds|payload too large/i,
    'skeytið of stórt',
  ],
  [
    /timeout|etimedout|econnrefused|econnreset|enotfound|socket hang up|network|security token|credential|unable to connect/i,
    'náðist ekki samband við póstþjónustu',
  ],
]

const failureDetail = (error: string | null): string =>
  FAILURE_DETAIL_PATTERNS.find(
    ([pattern]) => error && pattern.test(error),
  )?.[1] ?? UNKNOWN_FAILURE_DETAIL

/** Timeline detail for a failed mailbox send; One's own text stays on the row. */
const MAILBOX_FAILURE_DETAIL = 'ekki tókst að senda í stafrænt pósthólf'

/** Timeline detail for a message delivered to the mailbox. */
const MAILBOX_SENT_DETAIL = 'sent í stafrænt pósthólf á island.is'

/** Timeline detail for a message delivered by email. */
const EMAIL_SENT_DETAIL = 'sent í tölvupósti'

/**
 * Timeline detail for an email whose send was cut off before its outcome
 * was saved. Never sent again: if the company did not get it, a new message
 * is the way to reach it.
 */
const EMAIL_UNCONFIRMED_DETAIL =
  'óvíst hvort tölvupósturinn fór — sendingin stöðvaðist áður en niðurstaðan var skráð; ef hann barst ekki þarf að senda ný skilaboð'

/** Timeline detail for a mailbox letter One did not confirm. */
const MAILBOX_UNCONFIRMED_DETAIL =
  'óvíst hvort skilaboðin bárust í stafrænt pósthólf — athugið í One áður en þau eru send aftur'

/** Every PDF starts with this, whatever its name says. */
const PDF_MAGIC = '%PDF-'

/** A mailbox outcome as stored on the recipient row, told apart from SES's. */
const mailboxError = (text: string): string => `mailbox: ${text}`

/** What one recipient's send came to. */
type DeliveryOutcome = {
  status: CompanyEmailRecipientStatusEnum
  channel: CompanyEmailChannelEnum
  error: string | null
  /**
   * One is down or in its Login backoff: nothing reached it, and waiting is
   * likely to help. The batch loop leaves such a row PENDING for the resume
   * task rather than failing it; a retry records it FAILED.
   */
  transient?: boolean
}

/** The columns a delivery's outcome writes on its recipient row. */
const outcomeValues = ({ status, channel, error }: DeliveryOutcome) => ({
  status,
  channel,
  error,
  sentAt: status === CompanyEmailRecipientStatusEnum.SENT ? new Date() : null,
  // The outcome is known: the row no longer reads as cut off mid-send.
  sendStartedAt: null,
})

const CUT_OFF_ERROR =
  'stopped while this recipient was being sent; it may have gone out'

/** How many batches one tick of the resume task ends, and sweeps. */
const TASK_BATCH_LIMIT = 20

/** How many cut-off rows one tick of the resume task settles. */
const TASK_ROW_LIMIT = 200

/**
 * `deliverOne`'s write of an outcome threw. The delivery itself returned
 * `outcome`: the message went out, or did not, as it says.
 */
class OutcomeWriteError extends Error {
  constructor(
    readonly row: CompanyEmailRecipientModel,
    readonly outcome: DeliveryOutcome,
    cause: unknown,
  ) {
    super(cause instanceof Error ? cause.message : String(cause))
    this.name = 'OutcomeWriteError'
  }
}

/** Whether the resume task will still pick a batch of this age up. */
const isResumable = (createdAt: Date, now: number): boolean =>
  now - createdAt.getTime() < COMPANY_EMAIL_RESUME_MAX_AGE_MS

/**
 * Whether a batch may still leave a row for the resume task, decided at the
 * moment of deferring. The batch is picked up once its heartbeat is stale and
 * on the next tick after that, and only while it is inside the resume window;
 * two ticks of headroom cover the tick and the run that takes it. Past this
 * the row is failed instead, and the admin retries it per company.
 */
const canStillDefer = (createdAt: Date, now: number): boolean =>
  isResumable(
    createdAt,
    now + COMPANY_EMAIL_STALE_MS + 2 * COMPANY_EMAIL_RESUME_TICK_MS,
  )

/** A mail attachment as `IDoeMailService.sendCustomEmail` takes it. */
type MailAttachment = { filename: string; content: Buffer; label: string }

/** A recipient as resolved, before any row is written. */
type ResolvedRecipient = {
  companyId: string
  companyName: string
  email: string | null
  status: CompanyEmailRecipientStatusEnum
  channel: CompanyEmailChannelEnum
}

@Injectable()
export class CompanyEmailService implements ICompanyEmailService {
  constructor(
    @Inject(LOGGER_PROVIDER) private readonly logger: Logger,
    @Inject(ICompanyService) private readonly companyService: ICompanyService,
    @Inject(ICompanyEventService)
    private readonly companyEventService: ICompanyEventService,
    @Inject(IDoeMailService) private readonly mailService: IDoeMailService,
    @Inject(IImportUploadService)
    private readonly uploadService: IImportUploadService,
    @Inject(IAWSService) private readonly aws: IAWSService,
    @Inject(IMailboxDeliveryService)
    private readonly mailboxDeliveryService: IMailboxDeliveryService,
    @Inject(IPdfRenderService)
    private readonly pdfRenderService: IPdfRenderService,
    @InjectModel(CompanyEmailModel)
    private readonly companyEmailModel: typeof CompanyEmailModel,
    @InjectModel(CompanyEmailRecipientModel)
    private readonly recipientModel: typeof CompanyEmailRecipientModel,
    @InjectModel(CompanyEmailAttachmentModel)
    private readonly attachmentModel: typeof CompanyEmailAttachmentModel,
  ) {}

  async presignAttachment(
    dto: PresignCompanyEmailAttachmentDto,
  ): Promise<PresignUploadResponseDto> {
    // Only the extension travels into the key; the rest is server generated. No
    // key is built from `filename`, including the archive one.
    const extension = dto.filename.split('.').pop() ?? ''

    return this.uploadService.createUpload(
      ImportUploadBoundary.MAIL_ATTACHMENT,
      { extension },
    )
  }

  async discardAttachment(
    dto: DiscardCompanyEmailAttachmentDto,
  ): Promise<void> {
    // `cleanupAfter` validates the key against the boundary before deleting, so a
    // client-supplied key cannot be aimed outside `doe-imports/mail-attachment/`.
    // Never throws — a lost cleanup is not something the admin can act on.
    await this.uploadService.cleanupAfter(
      dto.key,
      ImportUploadBoundary.MAIL_ATTACHMENT,
    )
  }

  async candidates(
    dto: CompanyEmailCandidatesQueryDto,
  ): Promise<CompanyEmailCandidatesDto> {
    const companyIds = dto.companyIds?.length ? dto.companyIds : undefined

    if (!!companyIds === !!dto.filter) {
      throw new BadRequestException(
        companyEmailMessages.recipientsNotSpecified(),
      )
    }

    const companies = companyIds
      ? await this.companyService.findMailRecipientsByIds(companyIds)
      : await this.companyService.findMailCandidatesByFilter(
          dto.filter as GetCompaniesQueryDto,
        )

    const mailbox = await this.mailboxGate()

    // The send's own classification, so the modal cannot warn by a rule that
    // merely agrees with it today.
    const skipReason = ({ status }: ResolvedRecipient) =>
      status === CompanyEmailRecipientStatusEnum.PENDING ? null : status

    return {
      candidates: companies.map((company) => ({
        companyId: company.id,
        companyName: company.name,
        nationalId: company.nationalId,
        email: company.email,
        mailboxSkipReason: skipReason(
          classifyForMailbox(company, mailbox.isOpen(company)),
        ),
        emailSkipReason: skipReason(classifyForEmail(company, null)),
      })),
      mailboxAvailable: mailbox.available,
    }
  }

  async preview(dto: SendCompanyEmailDto): Promise<CompanyEmailPreviewDto> {
    if ((dto.attachments?.length ?? 0) > MAX_ATTACHMENTS) {
      throw new BadRequestException(
        companyEmailMessages.tooManyAttachments(MAX_ATTACHMENTS),
      )
    }

    // Validated here too, so a mistyped copy address is caught while composing.
    normaliseCopyToEmail(dto.copyToEmail)

    const resolved = await this.resolveRecipients(dto)

    const recipients = resolved.filter(
      (r) => r.status === CompanyEmailRecipientStatusEnum.PENDING,
    )
    const skipped = resolved.filter(
      (r) => r.status !== CompanyEmailRecipientStatusEnum.PENDING,
    )

    // The same attachment checks `send` runs, on the same recipients: a
    // preview that passes a file the send then refuses is the "previews clean,
    // rejected at submit" bug. It costs reading the objects once more.
    await this.fetchAttachments(dto.attachments ?? [], hasMailbox(recipients))

    return {
      // Same sanitising pass as `send`, so the confirmation step renders the
      // bytes that will actually be delivered.
      bodyHtml: simpleSanitize(dto.bodyHtml),
      recipients: recipients.map(
        ({ companyId, companyName, email, channel }) => ({
          companyId,
          companyName,
          email,
          channel,
        }),
      ),
      skipped: skipped.map(({ companyId, companyName, email, status }) => ({
        companyId,
        companyName,
        email,
        reason: status,
      })),
      recipientCount: recipients.length,
      skippedCount: skipped.length,
    }
  }

  async send(
    dto: SendCompanyEmailDto,
    actorUserId: string,
  ): Promise<SendCompanyEmailResponseDto> {
    const resolved = await this.resolveRecipients(dto)

    const deliverable = resolved.filter(
      (r) => r.status === CompanyEmailRecipientStatusEnum.PENDING,
    )

    // Refused rather than accepted as an empty batch: a 202 would say the message
    // was on its way when no one is going to receive it.
    if (deliverable.length === 0) {
      throw new BadRequestException(companyEmailMessages.noRecipients())
    }

    const attachments = dto.attachments ?? []
    if (attachments.length > MAX_ATTACHMENTS) {
      throw new BadRequestException(
        companyEmailMessages.tooManyAttachments(MAX_ATTACHMENTS),
      )
    }

    // Before `fetchAttachments`, so a mistyped copy address is refused without
    // spending up to 5MB of S3 reads first.
    const copyToEmail = normaliseCopyToEmail(dto.copyToEmail)

    // Fetched in the request, not in the loop: the size cap is only enforceable by
    // reading the objects, and a cap enforced after the 202 has nothing to reject.
    const buffers = await this.fetchAttachments(
      attachments,
      hasMailbox(deliverable),
    )

    // Sanitised before storing; delivery and the timeline read-back both use this
    // stored value, and `preview` runs the same pass.
    const bodyHtml = simpleSanitize(dto.bodyHtml)

    const batch = await this.companyEmailModel.create({
      subject: dto.subject,
      bodyHtml,
      createdByUserId: actorUserId,
      status: CompanyEmailStatusEnum.QUEUED,
      filter: dto.filter
        ? (JSON.parse(JSON.stringify(dto.filter)) as Record<string, unknown>)
        : null,
      // Stored on the batch rather than passed to `deliver`, so a resume knows who
      // the copy is for. `copySentAt` records whether it has already gone.
      copyToEmail,
    })

    await this.recipientModel.bulkCreate(
      resolved.map((recipient) => ({
        companyEmailId: batch.id,
        companyId: recipient.companyId,
        companyName: recipient.companyName,
        email: recipient.email,
        status: recipient.status,
        channel: recipient.channel,
      })),
    )

    if (attachments.length) {
      await this.attachmentModel.bulkCreate(
        attachments.map((attachment, index) => ({
          companyEmailId: batch.id,
          filename: attachment.filename,
          s3Key: attachment.key,
          sizeBytes: buffers[index].length,
        })),
      )
    }

    const recipientCount = deliverable.length

    // After the commit: the loop reads the rows written above through its own
    // queries, so starting earlier would find an empty batch.
    const mailAttachments = toMailAttachments(
      attachments.map(({ filename }, index) => ({
        filename,
        content: buffers[index],
      })),
    )

    await this.runAfterCommit(`company email ${batch.id}`, () =>
      this.deliver(
        batch.id,
        dto.subject,
        bodyHtml,
        mailAttachments,
        actorUserId,
        // A new batch has no heartbeat yet.
        null,
      ),
    )

    this.logger.info('Queued company email', {
      context: LOGGING_CONTEXT,
      companyEmailId: batch.id,
      recipientCount,
      skippedCount: resolved.length - recipientCount,
      attachmentCount: attachments.length,
    })

    return {
      id: batch.id,
      recipientCount,
      mailboxCount: deliverable.filter(
        (r) => r.channel === CompanyEmailChannelEnum.MAILBOX,
      ).length,
      skippedCount: resolved.length - recipientCount,
    }
  }

  async getById(id: string): Promise<CompanyEmailDto> {
    const batch = await this.companyEmailModel.findOneOrThrow(
      {
        where: { id },
        include: [
          { model: UserModel, as: 'createdBy', required: false },
          {
            model: CompanyEmailAttachmentModel,
            as: 'attachments',
            required: false,
          },
        ],
      },
      companyEmailMessages.notFound(id),
    )

    const counts = await this.countByStatus(id)

    const attachments: CompanyEmailAttachmentDto[] = (
      batch.attachments ?? []
    ).map((attachment) => ({
      id: attachment.id,
      filename: attachment.filename,
      sizeBytes: attachment.sizeBytes,
    }))

    return {
      id: batch.id,
      subject: batch.subject,
      bodyHtml: batch.bodyHtml,
      status: batch.status,
      createdByName: batch.createdBy
        ? `${batch.createdBy.firstName} ${batch.createdBy.lastName}`
        : null,
      sentCount: counts[CompanyEmailRecipientStatusEnum.SENT],
      failedCount: counts[CompanyEmailRecipientStatusEnum.FAILED],
      // Apart from the failures: these may have arrived (a letter One may
      // hold, an email that may be out), so they are not safe to resend the
      // way a failure is.
      unconfirmedCount:
        counts[CompanyEmailRecipientStatusEnum.MAILBOX_UNCONFIRMED] +
        counts[CompanyEmailRecipientStatusEnum.EMAIL_UNCONFIRMED],
      skippedCount:
        counts[CompanyEmailRecipientStatusEnum.SKIPPED_NO_EMAIL] +
        counts[CompanyEmailRecipientStatusEnum.SKIPPED_QUARANTINED] +
        counts[CompanyEmailRecipientStatusEnum.SKIPPED_MAILBOX_CLOSED],
      pendingCount: counts[CompanyEmailRecipientStatusEnum.PENDING],
      copyToEmail: batch.copyToEmail,
      attachments,
      createdAt: batch.createdAt,
      completedAt: batch.completedAt,
    }
  }

  async retryRecipient(
    companyEmailId: string,
    companyId: string,
    actorUserId: string,
  ): Promise<void> {
    const batch = await this.companyEmailModel.findOneOrThrow(
      {
        where: { id: companyEmailId },
        include: [
          {
            model: CompanyEmailAttachmentModel,
            as: 'attachments',
            required: false,
          },
        ],
      },
      companyEmailMessages.notFound(companyEmailId),
    )

    // A batch the loop is still walking, or that the resume task will pick
    // up, is left to it: a resume run reads PENDING rows, so a row this retry
    // had claimed would be delivered twice. A batch stranded past the resume
    // window counts as live too, until `endStrandedBatches` ends it (within
    // a few ticks: `TASK_BATCH_LIMIT` per tick, oldest first): that sweep
    // fails PENDING rows, so a row claimed before it would be marked FAILED
    // mid-send. The
    // admin is told which of the two it is.
    const now = Date.now()
    if (isBatchLive(batch)) {
      throw new BadRequestException(
        isStranded(batch, now)
          ? companyEmailMessages.retryWhileEnding()
          : companyEmailMessages.retryWhileSending(),
      )
    }

    const rows = await this.recipientModel.findAll({
      where: {
        companyEmailId,
        companyId,
        ...retryableWhere(now, batch.completedAt),
      },
      attributes: ['id', 'channel'],
      include: [
        {
          model: CompanyModel,
          as: 'company',
          attributes: ['id', 'nationalId', 'quarantined'],
          required: false,
        },
      ],
    })
    if (!rows.length) {
      // A retry that is still under way (or died within the last
      // `COMPANY_EMAIL_STALE_MS`) holds the company's rows PENDING, touched
      // after the batch ended. A row the batch run left PENDING is not one.
      const inFlight = batch.completedAt
        ? await this.recipientModel.count({
            where: {
              companyEmailId,
              companyId,
              ...claimedByRetryWhere(batch.completedAt),
            },
          })
        : 0
      throw new BadRequestException(
        inFlight > 0
          ? companyEmailMessages.retryInProgress()
          : companyEmailMessages.notRetryable(),
      )
    }

    // Checked here as well as in the delivery: the email path has no
    // quarantine check of its own, and a closed mailbox should be a reason
    // the admin reads, not a second FAILED entry.
    const company = rows[0].company
    if (company?.quarantined) {
      throw new BadRequestException(companyEmailMessages.retryQuarantined())
    }
    const hasMailboxRow = rows.some(
      (r) => r.channel === CompanyEmailChannelEnum.MAILBOX,
    )
    if (
      hasMailboxRow &&
      !(company && (await this.mailboxGate()).isOpen(company))
    ) {
      throw new BadRequestException(companyEmailMessages.retryMailboxClosed())
    }
    // Every refusal comes before the claim, so a refused retry writes nothing.
    const toRearm = hasMailboxRow
      ? await this.checkMailboxRetry(companyEmailId, companyId)
      : null

    const mailAttachments = toMailAttachments(
      await this.readBatchAttachments(batch.attachments ?? []),
    )

    // Every failed address of the company, not one: a single-company send
    // has a row per address, and the timeline entry the admin clicked does
    // not say which. Claimed by a conditional update that also stamps
    // `updatedAt`, so two clicks retry once and a PENDING row is taken over
    // only once it has gone stale.
    const [, claimedRows] = await this.recipientModel.update(
      {
        status: CompanyEmailRecipientStatusEnum.PENDING,
        error: null,
        sendStartedAt: null,
      },
      {
        where: {
          id: rows.map((r) => r.id),
          companyEmailId,
          ...retryableWhere(now, batch.completedAt),
        },
        returning: true,
      },
    )
    if (!claimedRows?.length) {
      throw new BadRequestException(companyEmailMessages.notRetryable())
    }

    // Only after a claim that held, so a lost race re-arms nothing. A re-arm
    // that loses its own race throws, rolling the claim back with the request.
    if (toRearm) {
      const rearmed = await this.mailboxDeliveryService.rearmExhausted(
        toRearm.deliveryId,
        toRearm.status,
        `Re-armed by a company message retry (user ${actorUserId})`,
      )
      if (!rearmed) {
        throw new BadRequestException(companyEmailMessages.notRetryable())
      }
    }

    this.logger.info('Retrying a company message for one company', {
      context: LOGGING_CONTEXT,
      companyEmailId,
      companyId,
      rowCount: claimedRows.length,
    })

    // After the commit, outside the batch loop: the batch keeps its status
    // and the sender's copy is not sent again.
    await this.runAfterCommit(`company email retry ${companyEmailId}`, () =>
      this.deliverRetry(
        companyEmailId,
        claimedRows.map((r) => r.id),
        batch.subject,
        batch.bodyHtml,
        mailAttachments,
        actorUserId,
      ),
    )
  }

  /**
   * Whether the batch's delivery for this company may be called again, and
   * the delivery to re-arm first if it spent its attempts.
   *
   * The retry reuses the batch's key, so One files the letter at most once:
   * a delivery with a filed document goes straight to the send step, and one
   * One already SENT answers SENT without a call, which heals the row.
   * Refused for a call under way (`busy`) and an outcome unknown (`unsafe`,
   * `unknown`), by `classifyResend` like every other reading of a delivery.
   */
  private async checkMailboxRetry(
    companyEmailId: string,
    companyId: string,
  ): Promise<{ deliveryId: string; status: MailboxDeliveryStatusEnum } | null> {
    const state = await this.mailboxDeliveryService.findDelivery(
      buildMailboxDeliveryIdempotencyKey({
        kind: MailboxDeliveryKindEnum.COMPANY_MESSAGE,
        companyId,
        discriminator: companyEmailId,
      }),
    )
    if (!state) return null

    const resend = classifyResend(state)
    switch (resend) {
      case 'busy':
        throw new BadRequestException(companyEmailMessages.retryWhileSending())
      case 'unsafe':
      case 'unknown':
        throw new BadRequestException(companyEmailMessages.retryNotSafe())
      // `resend` calls One again under the key; `sent` answers SENT without
      // a call. `none` cannot happen: no row returned above.
      case 'none':
      case 'resend':
      case 'sent':
        break
      default: {
        // A new class is a compile error here; at runtime it is refused.
        const unhandled: never = resend
        throw new BadRequestException(
          companyEmailMessages.retryNotSafe(),
          String(unhandled),
        )
      }
    }
    return state.exhausted
      ? { deliveryId: state.deliveryId, status: state.status }
      : null
  }

  /**
   * Deliver the rows a retry claimed. A row whose delivery throws before
   * any send goes back to FAILED, so it can be retried again. One whose send
   * returned but whose write threw gets that outcome written again; if that
   * fails too it stays PENDING with its `sendStartedAt`, so no retry takes it
   * over and the resume task settles it as unconfirmed. A row a restart left
   * PENDING before its send started is taken over by a later retry once
   * stale.
   */
  private async deliverRetry(
    companyEmailId: string,
    ids: string[],
    subject: string,
    bodyHtml: string,
    mailAttachments: MailAttachment[],
    actorUserId: string,
  ): Promise<void> {
    let rows: CompanyEmailRecipientModel[]
    try {
      rows = await this.recipientModel.findAll({
        where: { id: ids, status: CompanyEmailRecipientStatusEnum.PENDING },
        include: [
          {
            model: CompanyModel,
            as: 'company',
            attributes: ['id', 'status'],
            required: false,
          },
        ],
      })
    } catch (error) {
      this.logger.error('Company message retry could not read its rows', {
        context: LOGGING_CONTEXT,
        companyEmailId,
        errorMessage: error instanceof Error ? error.message : String(error),
      })
      return
    }

    for (const row of rows) {
      try {
        await this.deliverOne(
          row,
          companyEmailId,
          subject,
          bodyHtml,
          mailAttachments,
          actorUserId,
        )
      } catch (error) {
        const errorMessage =
          error instanceof Error ? error.message : String(error)
        this.logger.error('Company message retry failed for a recipient', {
          context: LOGGING_CONTEXT,
          companyEmailId,
          companyId: row.companyId,
          errorMessage,
        })
        // The send returned and its write threw: record what happened. A
        // put-back to FAILED would offer to send a sent email again.
        if (error instanceof OutcomeWriteError) {
          // A failure is logged there; the row keeps its send marker.
          await this.rewriteOutcome(
            row,
            error.outcome,
            companyEmailId,
            subject,
            actorUserId,
          )
          continue
        }
        await this.recipientModel
          .update(
            {
              status: CompanyEmailRecipientStatusEnum.FAILED,
              error: `retry aborted: ${errorMessage}`.slice(0, 500),
            },
            {
              where: {
                id: row.id,
                status: CompanyEmailRecipientStatusEnum.PENDING,
              },
            },
          )
          .catch((putBackError) => {
            // Left PENDING: a later retry takes it over once stale, or, if
            // the send marker could not be cleared either, the resume task
            // settles it as cut off.
            this.logger.error(
              'Could not put a failed company message retry back to FAILED',
              {
                context: LOGGING_CONTEXT,
                companyEmailId,
                companyId: row.companyId,
                errorMessage:
                  putBackError instanceof Error
                    ? putBackError.message
                    : String(putBackError),
              },
            )
          })
      }
    }
  }

  /**
   * A sent batch's attachments, wherever they are kept now: still staged, or
   * moved to the archive bucket once the batch ended.
   */
  private async readBatchAttachments(
    attachments: CompanyEmailAttachmentModel[],
  ): Promise<{ filename: string; content: Buffer }[]> {
    const bucket = archiveBucket()
    const files: { filename: string; content: Buffer }[] = []

    for (const attachment of attachments) {
      try {
        const content =
          attachment.archived && bucket
            ? (
                await this.aws.getObjectBuffer(attachment.s3Key, bucket, {
                  maxBytes: MAX_SINGLE_ATTACHMENT_BYTES,
                })
              ).unwrap()
            : await this.uploadService.fetchObject(
                attachment.s3Key,
                ImportUploadBoundary.MAIL_ATTACHMENT,
                MAX_SINGLE_ATTACHMENT_BYTES,
              )
        files.push({ filename: attachment.filename, content })
      } catch (error) {
        this.logger.warn('Could not read a company message attachment', {
          context: LOGGING_CONTEXT,
          companyEmailId: attachment.companyEmailId,
          errorMessage: error instanceof Error ? error.message : String(error),
        })
        throw new BadRequestException(
          companyEmailMessages.attachmentUnreadable(attachment.filename),
        )
      }
    }

    return files
  }

  async settleReconciledMailbox(
    companyEmailId: string,
    companyId: string,
    outcome: ReconcileOutcome,
    actorUserId: string,
  ): Promise<void> {
    const row = await this.recipientModel.findOne({
      where: {
        companyEmailId,
        companyId,
        status: CompanyEmailRecipientStatusEnum.MAILBOX_UNCONFIRMED,
      },
      include: [
        {
          model: CompanyModel,
          as: 'company',
          attributes: ['id', 'status'],
          required: false,
        },
      ],
      transaction: null,
    })
    // Only an unconfirmed row: one the batch settled itself already has its
    // entry on the timeline.
    if (!row) return

    const status =
      outcome === 'SENT'
        ? CompanyEmailRecipientStatusEnum.SENT
        : CompanyEmailRecipientStatusEnum.FAILED
    const error =
      outcome === 'SENT' ? null : mailboxError('not sent, confirmed in One')
    // Autocommitted, like the entry below: `settleUncertain` has already
    // committed the delivery, so nothing reconciles this recipient again. If
    // this write fails, the recipient stays MAILBOX_UNCONFIRMED and the
    // reconcile's error log is the only trace — it is fixed by hand.
    const [affected] = await this.recipientModel.update(
      {
        status,
        sentAt: outcome === 'SENT' ? new Date() : null,
        error,
      },
      {
        where: {
          id: row.id,
          status: CompanyEmailRecipientStatusEnum.MAILBOX_UNCONFIRMED,
        },
        transaction: null,
      },
    )
    if (affected === 0) return

    const batch = await this.companyEmailModel.findByPk(companyEmailId, {
      attributes: ['id', 'subject'],
      transaction: null,
    })
    if (!batch) {
      // Unreachable while the recipient's foreign key holds; logged rather
      // than written as an entry with an empty subject.
      this.logger.warn(
        `Company message ${companyEmailId} not found — reconcile not recorded on the timeline`,
        { context: LOGGING_CONTEXT, companyEmailId, companyId },
      )
      return
    }

    // The person who confirmed it, not the batch's sender: the entry records
    // what they settled. The entry is autocommitted by the event service.
    await this.emitOutcome(
      row,
      companyEmailId,
      batch.subject,
      status,
      error,
      actorUserId,
    )
  }

  async claimStaleBatch(): Promise<string | null> {
    const stale = await this.companyEmailModel.findAll({
      where: staleBatchWhere(new Date()),
      attributes: ['id'],
      order: [['createdAt', 'ASC']],
    })

    for (const { id } of stale) {
      // Conditional on still being stale, so of two containers that both found
      // it, one claims it. `transaction: null`: the task calls this inside its
      // lock's transaction, and the claim must hold as soon as it is made.
      const [affected] = await this.companyEmailModel.update(
        { heartbeatAt: new Date() },
        {
          where: { id, ...staleBatchWhere(new Date()) },
          transaction: null,
        },
      )
      if (affected === 1) return id
    }

    return null
  }

  async resumeBatch(companyEmailId: string): Promise<void> {
    const batch = await this.companyEmailModel.findOne({
      where: { id: companyEmailId },
      include: [
        {
          model: CompanyEmailAttachmentModel,
          as: 'attachments',
          required: false,
        },
      ],
    })
    // Settled since it was claimed: a late resume would emit every row's
    // timeline entry again.
    if (
      !batch ||
      (batch.status !== CompanyEmailStatusEnum.QUEUED &&
        batch.status !== CompanyEmailStatusEnum.SENDING)
    ) {
      return
    }

    this.logger.warn('Resuming a company email batch its process left', {
      context: LOGGING_CONTEXT,
      companyEmailId,
      status: batch.status,
    })

    // Usually still staged: they are archived once a batch ends, and a resume
    // only ever runs a batch that has not ended. A file that cannot be read
    // means the batch cannot go out as written, so it fails, and its PENDING
    // rows name who never got it.
    let files: { filename: string; content: Buffer }[]
    try {
      files = await this.readBatchAttachments(batch.attachments ?? [])
    } catch (error) {
      this.logger.error(
        'Could not resume a company email batch: an attachment is unreadable',
        {
          context: LOGGING_CONTEXT,
          companyEmailId,
          errorMessage: error instanceof Error ? error.message : String(error),
        },
      )
      await this.endBatch(
        companyEmailId,
        { heartbeatAt: batch.heartbeatAt },
        {
          subject: batch.subject,
          actorUserId: batch.createdByUserId,
          error: 'an attachment could no longer be read',
        },
      )
      return
    }

    await this.deliver(
      companyEmailId,
      batch.subject,
      batch.bodyHtml,
      toMailAttachments(files),
      batch.createdByUserId,
      // The heartbeat the claim wrote: the token this run holds the batch by.
      batch.heartbeatAt,
    )
  }

  /**
   * Resolve "who should get this" into a classified list.
   *
   * Matched companies that cannot receive the message on the chosen channel
   * are kept in the result, so the preview can say why. A filter resolves to
   * exactly what the register list and `candidates` show for it (a search
   * lifts the default hides); explicit `companyIds` apply none. Quarantined
   * companies appear as skipped either way and are never sent to.
   */
  private async resolveRecipients(
    dto: SendCompanyEmailDto,
  ): Promise<ResolvedRecipient[]> {
    const companyIds = dto.companyIds?.length ? dto.companyIds : undefined
    const filter = dto.filter

    // Exclusive, and one is required. Narrowing on the values rather than on two
    // booleans lets the branch below type-check without an assertion.
    if (!!companyIds === !!filter) {
      throw new BadRequestException(
        companyEmailMessages.recipientsNotSpecified(),
      )
    }

    const companies = companyIds
      ? await this.companyService.findMailRecipientsByIds(companyIds)
      : await this.companyService.findMailCandidatesByFilter(
          filter as GetCompaniesQueryDto,
        )

    if (dto.channel === CompanyEmailChannelEnum.MAILBOX) {
      // Refused, not ignored: an address typed for a mailbox send is one the
      // admin believes the letter goes to.
      if (dto.recipientEmails?.some((email) => email.trim())) {
        throw new BadRequestException(
          companyEmailMessages.recipientEmailsOnMailbox(),
        )
      }
      const { isOpen: mailboxOpen } = await this.mailboxGate()
      return companies.map((company) =>
        classifyForMailbox(company, mailboxOpen(company)),
      )
    }

    // Admin-typed addresses apply only when exactly one company is addressed —
    // there is otherwise no one company they could be the addresses of.
    const addresses =
      companies.length === 1
        ? normaliseRecipientEmails(dto.recipientEmails)
        : []

    if (!addresses.length) {
      return companies.map((company) => classifyForEmail(company, null))
    }

    const [company] = companies

    // One skipped row for the company, not one per address: quarantine is a fact
    // about the company, and N identical rows would inflate the skipped count.
    if (company.quarantined) {
      return [classifyForEmail(company, addresses[0])]
    }

    // One message per address, never a shared To line — that would tell each
    // recipient who else the Directorate writes to at their employer.
    return addresses.map((address) => classifyForEmail(company, address))
  }

  /**
   * Whether the island.is mailbox is open for a company, and whether it is
   * open for anyone at all. Read once per call: the register can be ~1 700
   * companies.
   */
  private async mailboxGate(): Promise<{
    isOpen: (company: { nationalId: string }) => boolean
    available: boolean
  }> {
    const test = await this.mailboxDeliveryService.mailboxOpenTest()
    return {
      isOpen: (company) => test.everyone ?? test.allows(company.nationalId),
      // `everyone: false` is the flag off or an empty allowlist.
      available: test.everyone !== false,
    }
  }

  /**
   * Read the staged attachments and enforce the size caps.
   *
   * Fetching through the boundary refuses a client-supplied key that points
   * outside the mail-attachment prefix.
   */
  private async fetchAttachments(
    attachments: { key: string; filename: string }[],
    mergedIntoLetter: boolean,
  ): Promise<Buffer[]> {
    const buffers: Buffer[] = []
    let total = 0

    for (const attachment of attachments) {
      let buffer: Buffer
      try {
        buffer = await this.uploadService.fetchObject(
          attachment.key,
          ImportUploadBoundary.MAIL_ATTACHMENT,
          MAX_SINGLE_ATTACHMENT_BYTES,
        )
      } catch (error) {
        this.logger.warn('Could not read a staged mail attachment', {
          context: LOGGING_CONTEXT,
          filename: attachment.filename,
          errorMessage: error instanceof Error ? error.message : String(error),
        })

        // Matched on the status, not `PayloadTooLargeException`: on S3 the 413
        // arrives as a bare `HttpException`. Kept separate from the unreadable
        // case so the admin looks for a smaller file, not a corrupt one.
        if (
          error instanceof HttpException &&
          error.getStatus() === HttpStatus.PAYLOAD_TOO_LARGE
        ) {
          throw new BadRequestException(
            companyEmailMessages.attachmentsTooLarge(
              MAX_ATTACHMENT_TOTAL_BYTES,
            ),
          )
        }

        throw new BadRequestException(
          companyEmailMessages.attachmentUnreadable(attachment.filename),
        )
      }

      // On the bytes: a mailbox letter merges its attachments into one PDF,
      // and a renamed .docx would only fail there, after the batch is queued.
      if (
        buffer.subarray(0, PDF_MAGIC.length).toString('latin1') !== PDF_MAGIC
      ) {
        throw new BadRequestException(
          companyEmailMessages.attachmentNotPdf(attachment.filename),
        )
      }

      // And through the merge itself, once, here, when a letter will merge it:
      // an encrypted or corrupt PDF passes the magic bytes but fails
      // `mergePdfs`, which runs after CreateCase, and would leave a case in One
      // for every company in the batch with no letter in it. Not for an
      // email-only send, which attaches the file as it is: a PDF with only an
      // owner password opens fine, and pdf-lib refuses it.
      if (mergedIntoLetter) {
        try {
          await mergePdfs([buffer])
        } catch (error) {
          this.logger.warn('A mail attachment cannot be merged into a letter', {
            context: LOGGING_CONTEXT,
            filename: attachment.filename,
            errorMessage:
              error instanceof Error ? error.message : String(error),
          })
          throw new BadRequestException(
            companyEmailMessages.attachmentNotMergeable(attachment.filename),
          )
        }
      }

      total += buffer.length
      // Running total, so several files just under the per-file cap cannot
      // together clear the batch cap.
      if (total > MAX_ATTACHMENT_TOTAL_BYTES) {
        throw new BadRequestException(
          companyEmailMessages.attachmentsTooLarge(MAX_ATTACHMENT_TOTAL_BYTES),
        )
      }

      buffers.push(buffer)
    }

    return buffers
  }

  /**
   * Walk the batch and send it. Runs detached, after the request has returned.
   *
   * Serially: SES enforces a per-second quota, and a fan-out over the register
   * would collect throttling rejections instead.
   */
  private async deliver(
    companyEmailId: string,
    subject: string,
    bodyHtml: string,
    mailAttachments: MailAttachment[],
    actorUserId: string,
    claimedHeartbeat: Date | null,
  ): Promise<void> {
    /*
     * The heartbeat is also the claim token. Each write is conditional on the
     * value this run last wrote, so a run whose batch has been taken over (it
     * stalled past `COMPANY_EMAIL_STALE_MS` and the resume task claimed it)
     * finds its write refused and stops, instead of emailing again the rows
     * the resume has already sent. At most the row it stalled on goes twice.
     */
    let heartbeat = claimedHeartbeat
    const holdClaim = async (
      values: { status?: CompanyEmailStatusEnum } = {},
    ): Promise<boolean> => {
      const next = new Date()
      const [affected] = await this.companyEmailModel.update(
        { ...values, heartbeatAt: next },
        {
          where: {
            id: companyEmailId,
            status: [
              CompanyEmailStatusEnum.QUEUED,
              CompanyEmailStatusEnum.SENDING,
            ],
            heartbeatAt: heartbeat,
          },
        },
      )
      if (affected !== 1) {
        this.logger.warn('Lost the claim on a company email batch; stopping', {
          context: LOGGING_CONTEXT,
          companyEmailId,
        })
        return false
      }
      heartbeat = next
      return true
    }

    try {
      // Read before claiming it, to tell a first run from a resume. Rows skipped at
      // resolve time need their timeline entry on a first run; emitting again on a
      // resume would double every skip entry.
      const existing = await this.companyEmailModel.findOne({
        where: { id: companyEmailId },
        attributes: ['status', 'copyToEmail', 'copySentAt', 'createdAt'],
      })
      const isFirstRun = existing?.status !== CompanyEmailStatusEnum.SENDING

      // The register status is joined once for the batch: `emitOutcome` records the
      // status the event happened under, and a filter without a `status` constraint
      // matches INACTIVE companies too.
      const rows = await this.recipientModel.findAll({
        where: { companyEmailId },
        include: [
          {
            model: CompanyModel,
            as: 'company',
            attributes: ['id', 'status'],
            required: false,
          },
        ],
        order: [['companyName', 'ASC']],
      })

      // Every skip's timeline entry before any send, and before the batch is
      // SENDING: a run that died part-way through the register would otherwise
      // leave the skips after that point without one, since a resume does not
      // emit them. A run that dies inside this pass is still QUEUED, so its
      // resume repeats the pass, and some entries twice.
      if (isFirstRun) {
        for (const row of rows) {
          if (row.status === CompanyEmailRecipientStatusEnum.PENDING) continue
          await this.emitOutcome(
            row,
            companyEmailId,
            subject,
            row.status,
            row.error,
            actorUserId,
          )
        }
      }

      if (!(await holdClaim({ status: CompanyEmailStatusEnum.SENDING }))) {
        return
      }

      // Before the recipients: a batch that dies halfway through the register
      // should still have put the sender's copy in their inbox.
      await this.sendCopy(
        companyEmailId,
        existing?.copyToEmail ?? null,
        existing?.copySentAt ?? null,
        subject,
        bodyHtml,
        mailAttachments,
      )

      /*
       * A One outage leaves the mailbox rows PENDING rather than failing all
       * of them inside the 60-second Login backoff. The email rows go on; the
       * batch stays SENDING, and once its heartbeat goes stale the resume task
       * runs it again. Only while that task would still pick it up, judged at
       * each deferral: an older batch fails the rows, which the admin then
       * retries per company.
       */
      const createdAt = existing?.createdAt ?? new Date()
      let mailboxDeferred = false

      for (const row of rows) {
        if (row.status !== CompanyEmailRecipientStatusEnum.PENDING) continue
        if (
          mailboxDeferred &&
          row.channel === CompanyEmailChannelEnum.MAILBOX
        ) {
          continue
        }

        // Before every row, so the resume task can tell this batch is alive,
        // and so this run stops once it no longer holds the batch.
        if (!(await holdClaim())) return

        const result = await this.deliverOne(
          row,
          companyEmailId,
          subject,
          bodyHtml,
          mailAttachments,
          actorUserId,
          { deferTransient: canStillDefer(createdAt, Date.now()) },
        )
        if (result === 'deferred') mailboxDeferred = true
      }

      if (mailboxDeferred) {
        this.logger.warn(
          'One is unavailable; leaving the mailbox rows of a company email batch for the resume task',
          { context: LOGGING_CONTEXT, companyEmailId },
        )
        return
      }

      await this.companyEmailModel.update(
        {
          status: CompanyEmailStatusEnum.COMPLETED,
          completedAt: new Date(),
        },
        { where: { id: companyEmailId, heartbeatAt: heartbeat } },
      )

      // Best-effort. The rows are already SENT and the batch COMPLETED, so an
      // archiving fault must not fall through and rewrite it to FAILED.
      await this.archiveAttachments(companyEmailId).catch((archiveError) =>
        this.logArchiveFailure(companyEmailId, archiveError),
      )

      this.logger.info('Finished sending company email', {
        context: LOGGING_CONTEXT,
        companyEmailId,
        recipientCount: rows.length,
      })
    } catch (error) {
      // Only faults that are not one recipient's — the database going away, or the
      // status update failing. A single failed send is handled per row.
      this.logger.error('Company email batch aborted', {
        context: LOGGING_CONTEXT,
        companyEmailId,
        errorMessage: error instanceof Error ? error.message : String(error),
      })

      // A delivery that returned has done its send (or found it cannot), so
      // a fault after that is the write of its outcome: write it again before
      // the sweep, which for a sent email would otherwise offer to send it
      // twice. First, so the batch reads as it ended, whoever ends it.
      if (error instanceof OutcomeWriteError) {
        await this.rewriteOutcome(
          error.row,
          error.outcome,
          companyEmailId,
          subject,
          actorUserId,
        )
      }

      // Best-effort. If the database is what failed the batch is left in SENDING,
      // with its PENDING rows naming exactly what never went out. An ended batch
      // is walked by nobody, so its PENDING rows (some may be waiting out a One
      // outage) become FAILED, each with its timeline entry and so its "Reyna
      // aftur". A row whose outcome could not be written again still carries
      // its `sendStartedAt`, so the sweep records it unconfirmed instead.
      await this.endBatch(
        companyEmailId,
        { heartbeatAt: heartbeat },
        {
          subject,
          actorUserId,
          error: 'batch aborted before this recipient was sent',
        },
      ).catch((updateError) => {
        this.logger.error(
          'Could not mark an aborted company email batch FAILED',
          {
            context: LOGGING_CONTEXT,
            companyEmailId,
            errorMessage:
              updateError instanceof Error
                ? updateError.message
                : String(updateError),
          },
        )
      })

      // Also attempted here: an aborted batch has still sent to some recipients, so
      // its attachments belong in the audit record. Best-effort, and after the
      // status update, so it cannot replace the error logged above.
      await this.archiveAttachments(companyEmailId).catch((archiveError) =>
        this.logArchiveFailure(companyEmailId, archiveError),
      )
    }
  }

  /**
   * End a batch FAILED, conditional on `where`, and when this call ended it,
   * settle its PENDING rows (`failLeftoverRows`). Returns whether this call
   * ended it. The one way a batch is ended early: on abort, on an unreadable
   * attachment and past the resume window.
   *
   * Outside any ambient transaction, so the end commits on its own and a
   * retry's read sees it.
   */
  private async endBatch(
    companyEmailId: string,
    where: Record<string | symbol, unknown>,
    leftover: { subject: string; actorUserId: string; error: string },
  ): Promise<boolean> {
    const endedAt = new Date()
    const [ended] = await this.companyEmailModel.update(
      { status: CompanyEmailStatusEnum.FAILED, completedAt: endedAt },
      { where: { ...where, id: companyEmailId }, transaction: null },
    )
    if (ended !== 1) return false

    await this.sweepBatch(
      companyEmailId,
      leftover.subject,
      leftover.actorUserId,
      leftover.error,
      endedAt,
    )
    return true
  }

  /**
   * `failLeftoverRows`, then `leftoversSweptAt` once it reached every row,
   * so the resume task's re-sweep looks at the batch only while it has not.
   * Returns how many rows it settled.
   */
  private async sweepBatch(
    companyEmailId: string,
    subject: string,
    actorUserId: string,
    error: string,
    endedAt: Date,
  ): Promise<number> {
    const { settled, complete } = await this.failLeftoverRows(
      companyEmailId,
      subject,
      actorUserId,
      error,
      endedAt,
    )
    if (complete) {
      await this.companyEmailModel
        .update(
          { leftoversSweptAt: new Date() },
          { where: { id: companyEmailId }, transaction: null },
        )
        .catch((failure) => {
          // Harmless: the re-sweep looks at the batch again and finds nothing.
          this.logger.warn('Could not mark a company email batch swept', {
            context: LOGGING_CONTEXT,
            companyEmailId,
            errorMessage:
              failure instanceof Error ? failure.message : String(failure),
          })
        })
    }
    return settled
  }

  /**
   * Write again an outcome whose first write threw (`OutcomeWriteError`):
   * the delivery returned it, so the message went out or did not, and the
   * row must say which rather than be failed and offered again.
   *
   * Conditional on PENDING because the first write may have committed and
   * only its reply been lost. Then nothing changes here, and the row is read
   * back: if it already holds this outcome, only its timeline entry is
   * missing, and it is written; any other status is logged and left. A
   * write that fails leaves the row PENDING with its `sendStartedAt`,
   * logged, for the resume task to settle as cut off.
   */
  private async rewriteOutcome(
    row: CompanyEmailRecipientModel,
    outcome: DeliveryOutcome,
    companyEmailId: string,
    subject: string,
    actorUserId: string,
  ): Promise<void> {
    try {
      const [changed] = await this.recipientModel.update(
        outcomeValues(outcome),
        {
          where: {
            id: row.id,
            status: CompanyEmailRecipientStatusEnum.PENDING,
          },
          transaction: null,
        },
      )
      if (changed !== 1) {
        const current = await this.recipientModel.findOne({
          where: { id: row.id },
          attributes: ['status'],
          transaction: null,
        })
        if (current?.status !== outcome.status) {
          this.logger.warn(
            'A company message row held another outcome when its write was repeated; left as it is',
            {
              context: LOGGING_CONTEXT,
              companyEmailId,
              recipientId: row.id,
              outcome: outcome.status,
              found: current?.status ?? null,
            },
          )
          return
        }
      }
      await this.emitOutcome(
        row,
        companyEmailId,
        subject,
        outcome.status,
        outcome.error,
        actorUserId,
      )
    } catch (failure) {
      this.logger.error(
        'A company message outcome could not be recorded after its write failed; the recipient is left PENDING',
        {
          context: LOGGING_CONTEXT,
          companyEmailId,
          recipientId: row.id,
          outcome: outcome.status,
          errorMessage:
            failure instanceof Error ? failure.message : String(failure),
        },
      )
    }
  }

  private logArchiveFailure(companyEmailId: string, error: unknown): void {
    this.logger.warn('Could not archive company email attachments', {
      context: LOGGING_CONTEXT,
      companyEmailId,
      errorMessage: error instanceof Error ? error.message : String(error),
    })
  }

  /**
   * Settle the PENDING rows of a batch that ended without them, each with
   * its timeline entry: FAILED, with its "Reyna aftur", when its send never
   * started; by `cutOffOutcome` when it started and its outcome was never
   * saved, so an email that may be out is not offered again.
   *
   * Row by row and conditional on the row still being PENDING and untouched
   * since `endedAt`: a retry's claim stamps `updatedAt`, so a row a retry
   * took over the moment the batch ended is never written under it. A row
   * this cannot reach stays PENDING and is logged; `complete` is false then.
   */
  private async failLeftoverRows(
    companyEmailId: string,
    subject: string,
    actorUserId: string,
    error: string,
    endedAt: Date,
  ): Promise<{ settled: number; complete: boolean }> {
    const untouched = leftByRunWhere(endedAt)
    let leftover: CompanyEmailRecipientModel[]
    try {
      leftover = await this.recipientModel.findAll({
        where: { companyEmailId, ...untouched },
        include: [
          {
            model: CompanyModel,
            as: 'company',
            attributes: ['id', 'status'],
            required: false,
          },
        ],
        transaction: null,
      })
    } catch (failure) {
      this.logger.error('Could not read the rows an ended batch left', {
        context: LOGGING_CONTEXT,
        companyEmailId,
        errorMessage:
          failure instanceof Error ? failure.message : String(failure),
      })
      return { settled: 0, complete: false }
    }

    let settled = 0
    let complete = true
    for (const row of leftover) {
      try {
        const outcome =
          row.sendStartedAt != null
            ? await this.cutOffOutcome(row, companyEmailId)
            : {
                status: CompanyEmailRecipientStatusEnum.FAILED,
                channel: row.channel,
                error,
              }
        const [changed] = await this.recipientModel.update(
          outcomeValues(outcome),
          { where: { id: row.id, ...untouched }, transaction: null },
        )
        if (changed !== 1) continue
        settled += 1
        await this.emitOutcome(
          row,
          companyEmailId,
          subject,
          outcome.status,
          outcome.error,
          actorUserId,
        )
      } catch (failure) {
        complete = false
        this.logger.error('Could not settle a row an ended batch left', {
          context: LOGGING_CONTEXT,
          companyEmailId,
          companyId: row.companyId,
          errorMessage:
            failure instanceof Error ? failure.message : String(failure),
        })
      }
    }
    return { settled, complete }
  }

  /**
   * End the QUEUED or SENDING batches the resume task will no longer pick
   * up: older than the resume window, with a stale heartbeat. Each becomes
   * FAILED (conditional on the heartbeat it was read with, so a live run is
   * never ended under it) and its PENDING rows are settled with their
   * timeline entries. Nothing is sent late: the admin decides, per company,
   * with "Reyna aftur".
   */
  async endStrandedBatches(): Promise<number> {
    const now = Date.now()
    const stranded = await this.companyEmailModel.findAll({
      where: strandedBatchWhere(now),
      attributes: ['id', 'subject', 'createdByUserId', 'heartbeatAt'],
      order: [['createdAt', 'ASC']],
      limit: TASK_BATCH_LIMIT,
    })

    let endedCount = 0
    for (const batch of stranded) {
      const ended = await this.endBatch(
        batch.id,
        {
          ...strandedBatchWhere(now),
          heartbeatAt: batch.heartbeatAt ?? { [Op.is]: null },
        },
        {
          subject: batch.subject,
          actorUserId: batch.createdByUserId,
          error: 'batch stopped before this recipient was sent',
        },
      )
      if (!ended) continue
      endedCount += 1

      this.logger.warn('Ended a company email batch past the resume window', {
        context: LOGGING_CONTEXT,
        companyEmailId: batch.id,
      })
      await this.archiveAttachments(batch.id).catch((archiveError) =>
        this.logArchiveFailure(batch.id, archiveError),
      )
    }
    return endedCount
  }

  /**
   * Sweep again the FAILED batches whose own end sweep did not reach every
   * row (its read failed, a row's write failed, or the process stopped
   * mid-loop): `leftoversSweptAt` is still null. Ended at least one tick
   * ago, so a sweep still running is not raced. Batches that ended before
   * this existed were marked swept by its migration and are never looked
   * at. Returns how many rows it settled.
   */
  async sweepEndedBatches(): Promise<number> {
    const batches = await this.companyEmailModel.findAll({
      where: {
        status: CompanyEmailStatusEnum.FAILED,
        leftoversSweptAt: null,
        completedAt: {
          [Op.lt]: new Date(Date.now() - COMPANY_EMAIL_RESUME_TICK_MS),
        },
      },
      attributes: ['id', 'subject', 'createdByUserId', 'completedAt'],
      order: [['completedAt', 'ASC']],
      limit: TASK_BATCH_LIMIT,
      transaction: null,
    })

    let settled = 0
    for (const batch of batches) {
      if (!batch.completedAt) continue
      settled += await this.sweepBatch(
        batch.id,
        batch.subject,
        batch.createdByUserId,
        'batch ended before this recipient was recorded',
        batch.completedAt,
      )
    }
    return settled
  }

  /**
   * The outcome of a row whose send was cut off. An email may be out and
   * cannot be checked: EMAIL_UNCONFIRMED, never sent again. A letter is
   * read from its delivery under the batch's key, as `deliverToMailbox`
   * reads one that threw: nothing reached One, FAILED and retryable under
   * the same key; SENT by its own record, SENT; anything else, or a read
   * that fails, MAILBOX_UNCONFIRMED.
   */
  private async cutOffOutcome(
    row: CompanyEmailRecipientModel,
    companyEmailId: string,
  ): Promise<DeliveryOutcome> {
    if (row.channel !== CompanyEmailChannelEnum.MAILBOX) {
      return {
        status: CompanyEmailRecipientStatusEnum.EMAIL_UNCONFIRMED,
        channel: CompanyEmailChannelEnum.EMAIL,
        error: CUT_OFF_ERROR,
      }
    }
    const channel = CompanyEmailChannelEnum.MAILBOX
    let state: MailboxDeliveryState | null | undefined
    try {
      state = await this.mailboxDeliveryService.findDelivery(
        buildMailboxDeliveryIdempotencyKey({
          kind: MailboxDeliveryKindEnum.COMPANY_MESSAGE,
          companyId: row.companyId,
          discriminator: companyEmailId,
        }),
      )
    } catch (readError) {
      this.logger.warn('Could not read back a company message delivery', {
        context: LOGGING_CONTEXT,
        companyEmailId,
        companyId: row.companyId,
        errorMessage:
          readError instanceof Error ? readError.message : String(readError),
      })
      state = undefined
    }
    switch (classifyResend(state)) {
      case 'none':
      case 'resend':
        return {
          status: CompanyEmailRecipientStatusEnum.FAILED,
          channel,
          error: mailboxError('cut off before One took the letter'),
        }
      case 'sent':
        return {
          status: CompanyEmailRecipientStatusEnum.SENT,
          channel,
          error: null,
        }
      default:
        return {
          status: CompanyEmailRecipientStatusEnum.MAILBOX_UNCONFIRMED,
          channel,
          error: mailboxError(CUT_OFF_ERROR),
        }
    }
  }

  /**
   * Settle the rows of ended batches whose send started and whose outcome
   * was never saved: a retry whose process died mid-send, or whose two
   * writes both failed. By `cutOffOutcome`, with a timeline entry: an email
   * unconfirmed and never sent again, a letter as its delivery reads. Only once
   * `sendStartedAt` is older than `COMPANY_EMAIL_STALE_MS`, so a send still
   * under way is left alone. Rows of a live batch are its loop's. Returns
   * how many rows it settled.
   */
  async settleUnconfirmedRows(): Promise<number> {
    const startedBefore = new Date(Date.now() - COMPANY_EMAIL_STALE_MS)
    const rows = await this.recipientModel.findAll({
      where: {
        status: CompanyEmailRecipientStatusEnum.PENDING,
        sendStartedAt: { [Op.lt]: startedBefore },
      },
      include: [
        {
          model: CompanyEmailModel,
          as: 'companyEmail',
          required: true,
          where: {
            status: [
              CompanyEmailStatusEnum.COMPLETED,
              CompanyEmailStatusEnum.FAILED,
            ],
          },
          attributes: ['id', 'subject', 'createdByUserId'],
        },
        {
          model: CompanyModel,
          as: 'company',
          attributes: ['id', 'status'],
          required: false,
        },
      ],
      order: [['sendStartedAt', 'ASC']],
      limit: TASK_ROW_LIMIT,
      transaction: null,
    })

    let settled = 0
    for (const row of rows) {
      // `required: true`: every row read carries its batch.
      const batch = row.companyEmail as CompanyEmailModel
      try {
        const outcome = await this.cutOffOutcome(row, batch.id)
        const [changed] = await this.recipientModel.update(
          outcomeValues(outcome),
          {
            where: {
              id: row.id,
              status: CompanyEmailRecipientStatusEnum.PENDING,
              sendStartedAt: row.sendStartedAt,
            },
            transaction: null,
          },
        )
        if (changed !== 1) continue
        settled += 1
        await this.emitOutcome(
          row,
          batch.id,
          batch.subject,
          outcome.status,
          outcome.error,
          batch.createdByUserId,
        )
      } catch (failure) {
        this.logger.error('Could not settle a cut-off company message row', {
          context: LOGGING_CONTEXT,
          companyEmailId: row.companyEmailId,
          companyId: row.companyId,
          errorMessage:
            failure instanceof Error ? failure.message : String(failure),
        })
      }
    }
    return settled
  }

  /**
   * Put one copy of the message in the sender's inbox, once per batch.
   *
   * Not a BCC on each message — a send at the whole register would deliver ~1700
   * copies to one person. `copySentAt` keeps a resume from sending a second.
   *
   * Best-effort: failing to deliver the copy must not mark a batch that reached
   * its actual recipients as failed. It writes no recipient row and no timeline
   * entry — it belongs to no company.
   */
  private async sendCopy(
    companyEmailId: string,
    copyToEmail: string | null,
    copySentAt: Date | null,
    subject: string,
    bodyHtml: string,
    mailAttachments: MailAttachment[],
  ): Promise<void> {
    if (!copyToEmail || copySentAt) return

    try {
      const result = await this.mailService.sendCustomEmail(
        copyToEmail,
        subject,
        bodyHtml,
        mailAttachments,
      )

      if (!result.ok) {
        this.logger.warn('Could not send the company email copy', {
          context: LOGGING_CONTEXT,
          companyEmailId,
          errorMessage: result.error,
        })
        return
      }

      await this.companyEmailModel.update(
        { copySentAt: new Date() },
        { where: { id: companyEmailId } },
      )
    } catch (error) {
      this.logger.warn('Could not send the company email copy', {
        context: LOGGING_CONTEXT,
        companyEmailId,
        errorMessage: error instanceof Error ? error.message : String(error),
      })
    }
  }

  /**
   * One PENDING recipient: send it, then record what happened.
   *
   * `sendStartedAt` is written before the send and cleared with the outcome,
   * so a row whose process died (or whose writes failed) between the two
   * reads as cut off, not as never attempted. Such a row met again here, on
   * a resume, is not emailed again: it is recorded unconfirmed. A mailbox
   * row is delivered again under its key, which One answers without filing
   * a second letter.
   */
  private async deliverOne(
    row: CompanyEmailRecipientModel,
    companyEmailId: string,
    subject: string,
    bodyHtml: string,
    mailAttachments: MailAttachment[],
    actorUserId: string,
    { deferTransient = false }: { deferTransient?: boolean } = {},
  ): Promise<'delivered' | 'deferred'> {
    if (row.sendStartedAt && row.channel === CompanyEmailChannelEnum.EMAIL) {
      await this.writeOutcome(row, companyEmailId, subject, actorUserId, {
        status: CompanyEmailRecipientStatusEnum.EMAIL_UNCONFIRMED,
        channel: CompanyEmailChannelEnum.EMAIL,
        error: CUT_OFF_ERROR,
      })
      return 'delivered'
    }

    // A throw here is before any send, so it reads as one.
    await row.update({ sendStartedAt: new Date() })

    let delivered: DeliveryOutcome
    try {
      delivered =
        row.channel === CompanyEmailChannelEnum.MAILBOX
          ? await this.deliverToMailbox(
              row,
              companyEmailId,
              subject,
              bodyHtml,
              mailAttachments,
            )
          : await this.deliverByEmail(
              row.email,
              subject,
              bodyHtml,
              mailAttachments,
            )
    } catch (deliveryError) {
      // Neither delivery rejects once it has sent: `sendCustomEmail` returns
      // its failure, and `deliverToMailbox` turns a throw into an outcome by
      // reading the delivery. A throw is before any send, so the row is not
      // cut off. If this write fails too the row keeps its marker and is
      // recorded unconfirmed: the safe side.
      await row.update({ sendStartedAt: null }).catch((clearError) =>
        this.logger.warn('Could not clear a company message send marker', {
          context: LOGGING_CONTEXT,
          companyEmailId,
          recipientId: row.id,
          errorMessage:
            clearError instanceof Error
              ? clearError.message
              : String(clearError),
        }),
      )
      throw deliveryError
    }
    const { status, channel, error, transient } = delivered

    // Left PENDING, with no timeline entry: the resume task delivers it
    // again under the same key, so the row is no longer marked cut off.
    if (transient && deferTransient) {
      await row.update({ sendStartedAt: null })
      return 'deferred'
    }

    await this.writeOutcome(row, companyEmailId, subject, actorUserId, {
      status,
      channel,
      error,
    })
    return 'delivered'
  }

  /**
   * Write a returned outcome and its timeline entry. Unconditional: the
   * caller holds the row (the batch's claim, or the retry's). A throw in the
   * write is told apart from a failed send (`OutcomeWriteError`), so the
   * caller can write the outcome again instead of failing a sent row.
   */
  private async writeOutcome(
    row: CompanyEmailRecipientModel,
    companyEmailId: string,
    subject: string,
    actorUserId: string,
    outcome: DeliveryOutcome,
  ): Promise<void> {
    const { status, error } = outcome
    try {
      await row.update(outcomeValues(outcome))
    } catch (cause) {
      throw new OutcomeWriteError(row, outcome, cause)
    }

    await this.emitOutcome(
      row,
      companyEmailId,
      subject,
      status,
      error,
      actorUserId,
    )
  }

  private async deliverByEmail(
    email: string | null,
    subject: string,
    bodyHtml: string,
    mailAttachments: MailAttachment[],
  ): Promise<DeliveryOutcome> {
    const channel = CompanyEmailChannelEnum.EMAIL

    if (!email) {
      // Belt and braces — `classify` already routes an address-less company
      // without an open mailbox to SKIPPED_NO_EMAIL.
      return {
        status: CompanyEmailRecipientStatusEnum.SKIPPED_NO_EMAIL,
        channel,
        error: null,
      }
    }

    const result = await this.mailService.sendCustomEmail(
      email,
      subject,
      bodyHtml,
      mailAttachments,
    )

    return result.ok
      ? { status: CompanyEmailRecipientStatusEnum.SENT, channel, error: null }
      : {
          status: CompanyEmailRecipientStatusEnum.FAILED,
          channel,
          error: result.error,
        }
  }

  /**
   * Send the message as a letter to the company's island.is mailbox.
   *
   * One delivery per company per batch: the key is built from the batch id, so
   * a resumed batch resumes the same delivery instead of sending it twice.
   *
   * Never emailed instead: the admin chose the mailbox. An answer given before
   * any call reached One (DISABLED, UNCONFIGURED, UNAVAILABLE without
   * `skipped`) is FAILED, safe to retry by the same key. Any other failure may
   * mean One holds or has sent the letter: the row is MAILBOX_UNCONFIRMED, or
   * FAILED when the delivery's own record shows nothing reached One.
   */
  private async deliverToMailbox(
    row: CompanyEmailRecipientModel,
    companyEmailId: string,
    subject: string,
    bodyHtml: string,
    mailAttachments: MailAttachment[],
  ): Promise<DeliveryOutcome> {
    const kind = MailboxDeliveryKindEnum.COMPANY_MESSAGE
    const outcome = (
      status: CompanyEmailRecipientStatusEnum,
      error: string | null = null,
    ): DeliveryOutcome => ({
      status,
      channel: CompanyEmailChannelEnum.MAILBOX,
      error,
    })

    const idempotencyKey = buildMailboxDeliveryIdempotencyKey({
      kind,
      companyId: row.companyId,
      discriminator: companyEmailId,
    })

    let result: DeliverToMailboxResult
    try {
      result = await this.mailboxDeliveryService.deliverToMailbox({
        idempotencyKey,
        kind,
        companyId: row.companyId,
        subject,
        pdf: () =>
          this.renderMessagePdf(
            subject,
            bodyHtml,
            row.companyName,
            mailAttachments,
          ),
      })
    } catch (error) {
      // `deliverToMailbox` recorded the outcome on its own row before it
      // rethrew: FAILED is a clean failure, UNCERTAIN means CreateDocument may
      // have filed the letter. Read it back to tell the two apart.
      const message = mailboxError(
        error instanceof Error ? error.message : String(error),
      )
      let state: MailboxDeliveryState | null | undefined
      try {
        state = await this.mailboxDeliveryService.findDelivery(idempotencyKey)
      } catch (readError) {
        this.logger.warn('Could not read back a company message delivery', {
          context: LOGGING_CONTEXT,
          companyEmailId,
          companyId: row.companyId,
          errorMessage:
            readError instanceof Error ? readError.message : String(readError),
        })
        state = undefined
      }

      // Nothing attempted, or nothing that reached the mailbox: FAILED, and
      // retryable under the same key. Sent by the delivery's own record (the
      // throw came after the send): SENT, as a retry would record it.
      // Anything else may be in the mailbox.
      switch (classifyResend(state)) {
        case 'none':
        case 'resend':
          return outcome(CompanyEmailRecipientStatusEnum.FAILED, message)
        case 'sent':
          return outcome(CompanyEmailRecipientStatusEnum.SENT)
        default:
          return outcome(
            CompanyEmailRecipientStatusEnum.MAILBOX_UNCONFIRMED,
            message,
          )
      }
    }

    if ('skipped' in result) {
      // One down (or out of attempts) for a delivery already under way, most
      // often a filed letter whose send failed. When nothing about it can
      // have reached the mailbox, it is FAILED and retryable under the same
      // key, which resumes at the send; otherwise unconfirmed.
      const error = mailboxError(`${result.status} (${result.skipped})`)
      let state: MailboxDeliveryState | null | undefined
      try {
        state = await this.mailboxDeliveryService.findDelivery(idempotencyKey)
      } catch (readError) {
        this.logger.warn('Could not read back a company message delivery', {
          context: LOGGING_CONTEXT,
          companyEmailId,
          companyId: row.companyId,
          errorMessage:
            readError instanceof Error ? readError.message : String(readError),
        })
        state = undefined
      }
      // `skipped` is answered only for a delivery row that exists, so `none`
      // here is not "nothing attempted": the row it answered about could not
      // be found again, which is not known safe. Only `resend` is FAILED.
      if (classifyResend(state) !== 'resend') {
        return outcome(
          CompanyEmailRecipientStatusEnum.MAILBOX_UNCONFIRMED,
          error,
        )
      }
      return {
        ...outcome(CompanyEmailRecipientStatusEnum.FAILED, error),
        transient: result.skipped === 'UNAVAILABLE',
      }
    }

    switch (result.status) {
      case 'SENT':
        return outcome(CompanyEmailRecipientStatusEnum.SENT)
      case 'QUARANTINED':
        return outcome(CompanyEmailRecipientStatusEnum.SKIPPED_QUARANTINED)
      case 'DISABLED':
      case 'UNCONFIGURED':
      case 'UNAVAILABLE': {
        // Never emailed instead: the admin chose the mailbox. UNAVAILABLE is
        // One down, or the 60-second backoff after a failed Login; DISABLED
        // and UNCONFIGURED are the integration switched off after the batch
        // was resolved. None of them reached One, so FAILED is safe to send
        // again as a new message.
        const reason =
          result.status === 'UNAVAILABLE'
            ? `${result.status}: ${result.reason}`
            : result.status

        this.logger.warn('Mailbox not reachable, company message not sent', {
          context: LOGGING_CONTEXT,
          companyEmailId,
          companyId: row.companyId,
          mailboxStatus: result.status,
        })

        return {
          ...outcome(
            CompanyEmailRecipientStatusEnum.FAILED,
            mailboxError(reason),
          ),
          // One down or backing off; DISABLED and UNCONFIGURED are switched
          // off, which waiting does not fix.
          transient: result.status === 'UNAVAILABLE',
        }
      }
      case 'UNCERTAIN':
      case 'IN_PROGRESS':
        return outcome(
          CompanyEmailRecipientStatusEnum.MAILBOX_UNCONFIRMED,
          mailboxError(`${result.status} (delivery ${result.deliveryId})`),
        )
    }
  }

  /** The letter, with the PDF attachments merged in after it. */
  private async renderMessagePdf(
    subject: string,
    bodyHtml: string,
    companyName: string,
    mailAttachments: MailAttachment[],
  ): Promise<Buffer> {
    const letter = buildCompanyMessageLetter(
      subject,
      bodyHtml,
      companyName,
      new Date(),
      mailAttachments.map((attachment) => attachment.filename),
    )
    const rendered = await this.pdfRenderService.renderHtml(
      letter.html,
      noticeLetterStyles,
      'letter',
    )

    return mailAttachments.length
      ? mergePdfs([
          rendered,
          ...mailAttachments.map((attachment) => attachment.content),
        ])
      : rendered
  }

  /**
   * Write the company's timeline entry for its outcome.
   *
   * Failures are swallowed and logged: losing one audit line must not abort a
   * batch that is still delivering to the rest.
   */
  private async emitOutcome(
    row: CompanyEmailRecipientModel,
    companyEmailId: string,
    subject: string,
    status: CompanyEmailRecipientStatusEnum,
    error: string | null,
    actorUserId: string,
  ): Promise<void> {
    const eventType = EVENT_FOR_STATUS[status]
    if (!eventType) return

    try {
      await this.companyEventService.emitCustomEmailOutcome(
        row.companyId,
        // Joined onto the row in `deliver`; the fallback is unreachable while the
        // foreign key holds.
        row.company?.status ?? CompanyStatusEnum.ACTIVE,
        eventType,
        companyEmailId,
        subject,
        // The reviewer who sent it, so the timeline reads "Jóna sendi tölvupóst"
        // rather than leaving an outbound message with no name against it.
        actorUserId,
        timelineDetail(row.channel, status, error),
      )
    } catch (eventError) {
      this.logger.error('Could not record company email outcome on timeline', {
        context: LOGGING_CONTEXT,
        companyEmailId,
        companyId: row.companyId,
        errorMessage:
          eventError instanceof Error ? eventError.message : String(eventError),
      })
    }
  }

  /**
   * Move each attachment from the staging prefix to the durable company-files
   * bucket, once the batch has gone out.
   *
   * With `AWS_DOE_COMPANY_FILES_BUCKET` unset nothing is moved *and* nothing is
   * deleted, so the staged object stays as the only copy. Best-effort otherwise:
   * the mail is already delivered.
   */
  private async archiveAttachments(companyEmailId: string): Promise<void> {
    const bucket = archiveBucket()
    const rows = await this.attachmentModel.findAll({
      where: { companyEmailId, archived: false },
    })

    if (!rows.length) return

    if (!bucket) {
      this.logger.warn(
        'Not archiving company email attachments — AWS_DOE_COMPANY_FILES_BUCKET is not set, so the staged objects are being kept as the only copy',
        { context: LOGGING_CONTEXT, companyEmailId, count: rows.length },
      )
      return
    }

    for (const row of rows) {
      // Captured before the update: `row.update` mutates `s3Key`, and the archive
      // key sits outside the mail-attachment prefix the boundary check allows.
      const stagedKey = row.s3Key

      try {
        const buffer = await this.uploadService.fetchObject(
          stagedKey,
          ImportUploadBoundary.MAIL_ATTACHMENT,
          MAX_SINGLE_ATTACHMENT_BYTES,
        )

        // One copy per batch, keyed by the staged basename rather than `filename`:
        // two attachments may share a name and collapse onto a single key.
        const stagedName = stagedKey.slice(stagedKey.lastIndexOf('/') + 1)
        const key = `company-emails/${companyEmailId}/${stagedName}`

        // Strip the characters that would break out of the unescaped
        // `Content-Disposition` header. The stored `filename` is left as typed.
        const headerName = row.filename.replace(/["\\/]|\p{Cc}/gu, '')

        const uploaded = await this.aws.uploadObject(
          bucket,
          key,
          headerName,
          buffer,
        )

        if (uploaded.result.ok === false) {
          this.logger.warn('Failed to archive a company email attachment', {
            context: LOGGING_CONTEXT,
            companyEmailId,
            errorMessage: uploaded.result.error.message,
          })
          continue
        }

        // Row first, delete second: a failed delete still leaves the row pointing
        // at a real object.
        await row.update({ s3Key: key, archived: true })
        await this.uploadService.cleanupAfter(
          stagedKey,
          ImportUploadBoundary.MAIL_ATTACHMENT,
        )
      } catch (error) {
        this.logger.warn('Failed to archive a company email attachment', {
          context: LOGGING_CONTEXT,
          companyEmailId,
          errorMessage: error instanceof Error ? error.message : String(error),
        })
      }
    }
  }

  /** Recipient counts per status, with every status present as zero. */
  private async countByStatus(
    companyEmailId: string,
  ): Promise<Record<CompanyEmailRecipientStatusEnum, number>> {
    const counts = Object.fromEntries(
      Object.values(CompanyEmailRecipientStatusEnum).map((status) => [
        status,
        0,
      ]),
    ) as Record<CompanyEmailRecipientStatusEnum, number>

    const rows = await this.recipientModel.findAll({
      where: { companyEmailId },
      attributes: ['status'],
    })

    for (const row of rows) {
      counts[row.status] += 1
    }

    return counts
  }

  /**
   * Run `work` once the ambient transaction commits, or immediately when there
   * is none — tests and callers outside the HTTP pipeline.
   */
  private async runAfterCommit(
    label: string,
    work: () => Promise<void>,
  ): Promise<void> {
    const transaction = getNamespace(CLS_NAMESPACE)?.get('transaction') as
      | Transaction
      | undefined

    if (!transaction) {
      await work()
      return
    }

    transaction.afterCommit(async () => {
      try {
        await work()
      } catch (error) {
        this.logger.error(`Post-commit ${label} failed`, {
          context: LOGGING_CONTEXT,
          message: error instanceof Error ? error.message : String(error),
        })
      }
    })
  }
}

/**
 * The timeline's detail for an outcome. Never the raw `error` — see
 * `failureDetail`. The transport's own text stays on the recipient row and in
 * the log.
 */
const timelineDetail = (
  channel: CompanyEmailChannelEnum,
  status: CompanyEmailRecipientStatusEnum,
  error: string | null,
): string | null => {
  const mailbox = channel === CompanyEmailChannelEnum.MAILBOX

  switch (status) {
    case CompanyEmailRecipientStatusEnum.SENT:
      return mailbox ? MAILBOX_SENT_DETAIL : EMAIL_SENT_DETAIL
    case CompanyEmailRecipientStatusEnum.FAILED:
      return mailbox ? MAILBOX_FAILURE_DETAIL : failureDetail(error)
    case CompanyEmailRecipientStatusEnum.MAILBOX_UNCONFIRMED:
      return MAILBOX_UNCONFIRMED_DETAIL
    case CompanyEmailRecipientStatusEnum.EMAIL_UNCONFIRMED:
      return EMAIL_UNCONFIRMED_DETAIL
    default:
      return SKIP_DETAIL[status] ?? null
  }
}

/**
 * Clean up the addresses the admin typed, and refuse the ones that are not.
 *
 * De-duplicated case-insensitively, keeping the admin's order. Throws where
 * `classify` skips: these are typos in a field the admin is looking at, and a
 * silent skip would never say why an address was dropped.
 */
const normaliseRecipientEmails = (values: string[] | undefined): string[] => {
  const seen = new Set<string>()
  const addresses: string[] = []

  for (const value of values ?? []) {
    const address = value.trim()
    if (!address) continue

    if (!looksLikeOneAddress(address)) {
      throw new BadRequestException(
        companyEmailMessages.invalidRecipientEmail(address),
      )
    }

    const key = address.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    addresses.push(address)
  }

  if (addresses.length > MAX_RECIPIENT_EMAILS) {
    throw new BadRequestException(
      companyEmailMessages.tooManyRecipientEmails(MAX_RECIPIENT_EMAILS),
    )
  }

  return addresses
}

/** The copy address, or null when the admin cleared the field. Same rules. */
const normaliseCopyToEmail = (
  value: string | null | undefined,
): string | null => {
  const address = value?.trim()
  if (!address) return null

  if (!looksLikeOneAddress(address)) {
    throw new BadRequestException(
      companyEmailMessages.invalidCopyToEmail(address),
    )
  }

  return address
}

/**
 * Decide, up front, what will happen to one company sent to the mailbox.
 *
 * Quarantine is checked first, as for email. A closed mailbox is a skip, not
 * a reason to email: the admin chose the channel.
 */
const classifyForMailbox = (
  company: CompanyMailRecipient,
  mailboxOpen: boolean,
): ResolvedRecipient => {
  const base = {
    companyId: company.id,
    companyName: company.name,
    email: null,
    channel: CompanyEmailChannelEnum.MAILBOX,
  }

  if (company.quarantined) {
    return {
      ...base,
      status: CompanyEmailRecipientStatusEnum.SKIPPED_QUARANTINED,
    }
  }

  return {
    ...base,
    status: mailboxOpen
      ? CompanyEmailRecipientStatusEnum.PENDING
      : CompanyEmailRecipientStatusEnum.SKIPPED_MAILBOX_CLOSED,
  }
}

/**
 * Decide, up front, what will happen to one company sent an email.
 *
 * Quarantine is checked before the address: a halted company should read as
 * quarantined rather than send the admin off to fill in an address.
 */
const classifyForEmail = (
  company: CompanyMailRecipient,
  overrideEmail: string | null,
): ResolvedRecipient => {
  const base = {
    companyId: company.id,
    companyName: company.name,
    channel: CompanyEmailChannelEnum.EMAIL,
  }

  if (company.quarantined) {
    return {
      ...base,
      email: overrideEmail ?? company.email,
      status: CompanyEmailRecipientStatusEnum.SKIPPED_QUARANTINED,
    }
  }

  const candidate = overrideEmail ?? company.email

  // `looksLikeOneAddress`, not an email regex: it rejects separated lists that
  // nodemailer would otherwise split into several deliveries.
  const email = candidate && looksLikeOneAddress(candidate) ? candidate : null

  return email
    ? { ...base, email, status: CompanyEmailRecipientStatusEnum.PENDING }
    : {
        ...base,
        email: null,
        status: CompanyEmailRecipientStatusEnum.SKIPPED_NO_EMAIL,
      }
}

/** Whether any of these recipients gets a mailbox letter. */
const hasMailbox = (
  recipients: { channel: CompanyEmailChannelEnum }[],
): boolean =>
  recipients.some((r) => r.channel === CompanyEmailChannelEnum.MAILBOX)

/**
 * What a company message's mailbox delivery means for sending it again
 * under the same key. The one reading of a delivery's state; each caller
 * (the retry gate, a delivery that threw, one that answered `skipped`) maps
 * the classes to its own answer.
 *
 *   none    no delivery row: nothing was attempted.
 *   resend  nothing reached the mailbox, or a filed document whose send
 *           failed: the same key resumes at the send, so nothing is filed
 *           twice.
 *   sent    One confirmed the send.
 *   busy    a worker holds a live lease and may be calling One now.
 *   unsafe  cut off mid-call (`interrupted`) or UNCERTAIN: One may hold it.
 *   unknown the row could not be read back (`undefined`), or its status is
 *           one this code does not know (a migration ahead of the code, a
 *           rollback). Treated like `unsafe`, never as safe.
 */
type ResendClass = 'none' | 'resend' | 'sent' | 'busy' | 'unsafe' | 'unknown'

const classifyResend = (
  state: MailboxDeliveryState | null | undefined,
): ResendClass => {
  if (state === null) return 'none'
  if (state === undefined) return 'unknown'
  if (state.inProgress) return 'busy'
  if (state.interrupted) return 'unsafe'
  if (state.sent) return 'sent'
  // Exhaustive, so a new delivery status is a compile error until someone
  // decides its class; at runtime an unknown one is `unknown`, not safe.
  switch (state.status) {
    case MailboxDeliveryStatusEnum.PENDING:
    case MailboxDeliveryStatusEnum.CASE_CREATED:
    case MailboxDeliveryStatusEnum.DOCUMENT_CREATED:
    case MailboxDeliveryStatusEnum.FAILED:
      return 'resend'
    case MailboxDeliveryStatusEnum.SENT:
      return 'sent'
    case MailboxDeliveryStatusEnum.UNCERTAIN:
      return 'unsafe'
    default: {
      const unhandled: never = state.status
      void unhandled
      return 'unknown'
    }
  }
}

/**
 * Whether a batch has, or will have, something walking its PENDING rows: any
 * QUEUED or SENDING batch. One with a fresh heartbeat is running, one within
 * the resume window is the resume task's, and one past it is ended by
 * `endStrandedBatches` on its next tick, which fails its PENDING rows.
 */
const isBatchLive = (batch: { status: CompanyEmailStatusEnum }): boolean =>
  batch.status === CompanyEmailStatusEnum.QUEUED ||
  batch.status === CompanyEmailStatusEnum.SENDING

/**
 * After a batch ends, the only writer of a PENDING row is a retry's claim,
 * which stamps `updatedAt` (a plain `Model.update`; a `silent` one, or any
 * new writer of PENDING rows, would break this reading). So a PENDING row
 * touched after `endedAt` is a retry's, and one untouched since is the batch
 * run's. The two halves are built here only.
 */
const claimedByRetryWhere = (endedAt: Date) => ({
  status: CompanyEmailRecipientStatusEnum.PENDING,
  updatedAt: { [Op.gt]: endedAt },
})

const leftByRunWhere = (endedAt: Date) => ({
  status: CompanyEmailRecipientStatusEnum.PENDING,
  updatedAt: { [Op.lte]: endedAt },
})

/**
 * A retry's claim that died before its send started: claimed after the
 * batch ended, untouched for `COMPANY_EMAIL_STALE_MS`, and with no
 * `sendStartedAt`. One whose send started is cut off, not abandoned: the
 * resume task settles it as unconfirmed, and no retry takes it over.
 */
const staleRetryClaimWhere = (endedAt: Date, now: number) => ({
  status: CompanyEmailRecipientStatusEnum.PENDING,
  sendStartedAt: null,
  updatedAt: {
    [Op.gt]: endedAt,
    [Op.lt]: new Date(now - COMPANY_EMAIL_STALE_MS),
  },
})

/**
 * The rows of an ended batch a retry may claim: FAILED, or a retry's own
 * claim that died before its send started (`staleRetryClaimWhere`). A row
 * the batch run itself left PENDING is never taken over: the sweeps settle
 * it. Only applied once `isBatchLive` is false, so `endedAt` is set;
 * without it only FAILED rows are claimed.
 */
const retryableWhere = (now: number, endedAt: Date | null) => ({
  [Op.or]: [
    { status: CompanyEmailRecipientStatusEnum.FAILED },
    ...(endedAt ? [staleRetryClaimWhere(endedAt, now)] : []),
  ],
})

/**
 * A QUEUED or SENDING batch with no heartbeat for `COMPANY_EMAIL_STALE_MS`,
 * created within `COMPANY_EMAIL_RESUME_MAX_AGE_MS`. A batch whose loop never
 * started has no heartbeat, so its age stands in.
 */
const staleBatchWhere = (now: Date) => {
  const cutoff = new Date(now.getTime() - COMPANY_EMAIL_STALE_MS)
  const oldest = new Date(now.getTime() - COMPANY_EMAIL_RESUME_MAX_AGE_MS)
  return {
    status: [CompanyEmailStatusEnum.QUEUED, CompanyEmailStatusEnum.SENDING],
    createdAt: { [Op.gte]: oldest },
    [Op.or]: [
      { heartbeatAt: { [Op.lt]: cutoff } },
      { heartbeatAt: null, createdAt: { [Op.lt]: cutoff } },
    ],
  }
}

/**
 * What makes a batch stranded: QUEUED or SENDING, created before
 * `createdBefore` (past the resume window), with no heartbeat since
 * `quietSince`. Both the query and the in-memory test read these.
 */
const strandedBounds = (now: number) => ({
  createdBefore: new Date(now - COMPANY_EMAIL_RESUME_MAX_AGE_MS),
  quietSince: new Date(now - COMPANY_EMAIL_STALE_MS),
})

/** `strandedBatchWhere` for a batch already read. */
const isStranded = (
  batch: {
    status: CompanyEmailStatusEnum
    createdAt: Date
    heartbeatAt: Date | null
  },
  now: number,
): boolean => {
  const { createdBefore, quietSince } = strandedBounds(now)
  return (
    isBatchLive(batch) &&
    batch.createdAt < createdBefore &&
    (batch.heartbeatAt === null || batch.heartbeatAt < quietSince)
  )
}

/**
 * A QUEUED or SENDING batch the resume task will no longer pick up: older
 * than `COMPANY_EMAIL_RESUME_MAX_AGE_MS`, with no heartbeat for
 * `COMPANY_EMAIL_STALE_MS`. The complement of `staleBatchWhere` in age.
 */
const strandedBatchWhere = (now: number) => {
  const { createdBefore, quietSince } = strandedBounds(now)
  return {
    status: [CompanyEmailStatusEnum.QUEUED, CompanyEmailStatusEnum.SENDING],
    createdAt: { [Op.lt]: createdBefore },
    [Op.or]: [{ heartbeatAt: { [Op.lt]: quietSince } }, { heartbeatAt: null }],
  }
}

/** Files as `IDoeMailService.sendCustomEmail` takes them, labelled by name. */
const toMailAttachments = (
  files: { filename: string; content: Buffer }[],
): MailAttachment[] =>
  files.map(({ filename, content }) => ({ filename, content, label: filename }))
