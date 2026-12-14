import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common'
import { InjectModel } from '@nestjs/sequelize'

import { type Logger, LOGGER_PROVIDER } from '@dmr.is/logging'

import { CompanyModel } from '../company/models/company.model'
import { CompanyReportModel } from '../company/models/company-report.model'
import { ICompanyEmailService } from '../company-email/company-email.service.interface'
import { buildMailboxDeliveryIdempotencyKey } from '../mailbox-delivery/mailbox-delivery.idempotency-key'
import { classifyDelivery } from '../mailbox-delivery/mailbox-delivery.service'
import {
  IMailboxDeliveryService,
  isMailboxDeliveryEnabled,
} from '../mailbox-delivery/mailbox-delivery.service.interface'
import {
  MailboxDeliveryKindEnum,
  MailboxDeliveryStatusEnum,
  MailboxDeliveryStepEnum,
} from '../mailbox-delivery/models/mailbox-delivery.enums'
import { MailboxDeliveryModel } from '../mailbox-delivery/models/mailbox-delivery.model'
import {
  classifyNoticeReason,
  MAILBOX_REASONS,
  NoticeReasonEnum,
} from '../notice-dispatch/notice-dispatch.reasons'
import { INoticeDispatchService } from '../notice-dispatch/notice-dispatch.service.interface'
import {
  NOTICE_MAILBOX_KINDS,
  noticeKindForMailboxKind,
} from '../notice-dispatch/notice-mailbox-kinds'
import {
  NoticeOutboxKindEnum,
  NoticeOutboxStatusEnum,
} from '../notice-outbox/models/notice-outbox.enums'
import { NoticeOutboxModel } from '../notice-outbox/models/notice-outbox.model'
import { ReportModel } from '../report/models/report.model'
import {
  NoticeIssueActionEnum,
  NoticeIssueChannelEnum,
  NoticeIssueDeliveryDto,
  NoticeIssueKindEnum,
  NoticeIssueRowDto,
  NoticeIssuesDto,
  NoticeIssueStatusEnum,
  OneSystemsCheckDto,
  RecentDeliveryDto,
  ReconcileDeliveryDto,
} from './dto/notice-issues.dto'
import { noticeIssuesMessages } from './notice-issues.messages'
import {
  INoticeIssuesService,
  NoticeIssueActor,
} from './notice-issues.service.interface'

const LOGGING_CONTEXT = 'NoticeIssuesService'

/** Rows of each list. A page of more than this means something larger is wrong. */
const LIST_LIMIT = 100

/** Recent sends shown below the issues on Tilkynningar. */
const RECENT_LIMIT = 20

const REMINDER_KINDS: ReminderKind[] = [
  MailboxDeliveryKindEnum.SALARY_REPORT_DEADLINE_REMINDER,
  MailboxDeliveryKindEnum.EQUALITY_REPORT_DEADLINE_REMINDER,
]

@Injectable()
export class NoticeIssuesService implements INoticeIssuesService {
  constructor(
    @Inject(LOGGER_PROVIDER) private readonly logger: Logger,
    @InjectModel(NoticeOutboxModel)
    private readonly noticeModel: typeof NoticeOutboxModel,
    @InjectModel(MailboxDeliveryModel)
    private readonly deliveryModel: typeof MailboxDeliveryModel,
    @InjectModel(ReportModel)
    private readonly reportModel: typeof ReportModel,
    @InjectModel(CompanyReportModel)
    private readonly companyReportModel: typeof CompanyReportModel,
    @InjectModel(CompanyModel)
    private readonly companyModel: typeof CompanyModel,
    @Inject(INoticeDispatchService)
    private readonly noticeDispatchService: INoticeDispatchService,
    @Inject(IMailboxDeliveryService)
    private readonly mailboxDeliveryService: IMailboxDeliveryService,
    @Inject(ICompanyEmailService)
    private readonly companyEmailService: ICompanyEmailService,
  ) {}

  async getIssues(): Promise<NoticeIssuesDto> {
    // Every FAILED notice, with no time window: unlike the daily alert
    // (`findFailedNotices`, the last week), this is the list a person works
    // through, and a failed notice stays until someone acts on it. Oldest
    // first, so the ones left longest are never the ones cut off.
    const failedRows = await this.noticeModel.findAll({
      where: { status: NoticeOutboxStatusEnum.FAILED },
      order: [['processedAt', 'ASC']],
      limit: LIST_LIMIT,
    })
    const failedTotal = await this.noticeModel.count({
      where: { status: NoticeOutboxStatusEnum.FAILED },
    })

    // The dispatcher's own definition, so this list and the daily alert
    // cannot disagree about what is overdue.
    const { notices: overdue, total: overdueTotal } =
      await this.noticeDispatchService.findOverdueNotices(LIST_LIMIT)
    const overdueRows = overdue.length
      ? await this.noticeModel.findAll({
          where: { id: overdue.map((n) => n.noticeId) },
          order: [['createdAt', 'ASC']],
        })
      : []

    const stuck = await this.mailboxDeliveryService.findStuckDeliveries(
      LIST_LIMIT,
      REMINDER_KINDS,
    )
    const stuckCounts =
      await this.mailboxDeliveryService.countStuckDeliveries(REMINDER_KINDS)
    const remindersTotal =
      stuckCounts.UNCERTAIN +
      stuckCounts.INTERRUPTED +
      stuckCounts.ATTEMPTS_EXHAUSTED
    const reminderRows = stuck.length
      ? await this.deliveryModel.findAll({
          where: {
            id: stuck.map((d) => d.deliveryId),
            kind: REMINDER_KINDS,
          },
          order: [['lastAttemptAt', 'ASC']],
        })
      : []

    const notices = [...failedRows, ...overdueRows]
    const context = await this.loadNoticeContext(notices)
    const companies = await this.companies([
      ...context.companyIds,
      ...reminderRows.map((d) => d.companyId),
    ])

    // The send path's own rule, read once for the page. A row with no filing
    // company goes the mailbox way whenever the flag is on, as the dispatcher
    // sends it (`mailboxOpenForRow`).
    const openTest = await this.mailboxDeliveryService.mailboxOpenTest()
    const mailboxOpen = (companyId: string | undefined): boolean =>
      companyId
        ? openTest.allows(companies.get(companyId)?.nationalId)
        : isMailboxDeliveryEnabled()

    const toRow = (
      row: NoticeOutboxModel,
      date: Date | null,
    ): NoticeIssueRowDto => {
      const report = context.reports.get(row.reportId)
      const companyId = context.filingCompany.get(row.reportId)
      const delivery = context.deliveries.get(row.id)
      const open = mailboxOpen(companyId)
      const reason = classifyNoticeReason(row.lastError)
      return {
        id: row.id,
        ...noticeStanding(row.status, delivery),
        channel: noticeChannel(row, reason, delivery, open),
        kind: NOTICE_ISSUE_KIND[row.kind],
        reason,
        noticeId: row.id,
        reportId: row.reportId,
        reportIdentifier: report?.identifier ?? null,
        reportType: report?.type ?? null,
        companyName: companyId
          ? (companies.get(companyId)?.name ?? null)
          : null,
        date,
        delivery: delivery ? toDeliveryDto(delivery) : null,
        mailboxOpen: open,
        mailboxOnly: mailboxOnly(row, delivery),
      }
    }

    const toReminderRow = (d: MailboxDeliveryModel): NoticeIssueRowDto => ({
      id: d.id,
      ...deliveryStanding(d, NoticeIssueStatusEnum.STOPPED, null),
      channel: NoticeIssueChannelEnum.MAILBOX,
      kind: REMINDER_ISSUE_KIND[d.kind as ReminderKind],
      reason: null,
      noticeId: null,
      reportId: null,
      reportIdentifier: null,
      reportType: null,
      companyName: companies.get(d.companyId)?.name ?? null,
      date: d.lastAttemptAt,
      delivery: toDeliveryDto(d),
      mailboxOpen: mailboxOpen(d.companyId),
      // A reminder has no email of its own here: it goes by the mailbox.
      mailboxOnly: true,
    })

    const items: NoticeIssueRowDto[] = [
      ...failedRows.map((row) => toRow(row, row.processedAt ?? row.createdAt)),
      ...overdueRows.map((row) => toRow(row, row.createdAt)),
      ...reminderRows.map(toReminderRow),
    ].sort(byStanding)

    return {
      items,
      total: failedTotal + overdueTotal + remindersTotal,
    }
  }

  async getRecentDeliveries(): Promise<RecentDeliveryDto[]> {
    const rows = await this.deliveryModel.findAll({
      where: { status: MailboxDeliveryStatusEnum.SENT },
      order: [['sentAt', 'DESC']],
      limit: RECENT_LIMIT,
    })
    const names = await this.companyNames(rows.map((d) => d.companyId))
    return rows.map((d) => ({
      delivery: toDeliveryDto(d),
      companyId: d.companyId,
      companyName: names.get(d.companyId) ?? null,
    }))
  }

  async checkOneSystems(actor: NoticeIssueActor): Promise<OneSystemsCheckDto> {
    const result = await this.mailboxDeliveryService.checkConnection()
    this.logger.info(
      `OneSystems connection checked by user ${actor.id}: ${result.ok ? 'ok' : result.reason}`,
      { context: LOGGING_CONTEXT, userId: actor.id, ok: result.ok },
    )
    return result
  }

  async retryNotice(noticeId: string, actor: NoticeIssueActor): Promise<void> {
    const notice = await this.noticeModel.findByPk(noticeId)
    if (!notice) {
      throw new NotFoundException(noticeIssuesMessages.noticeNotFound(noticeId))
    }
    if (notice.status !== NoticeOutboxStatusEnum.FAILED) {
      throw new ConflictException(
        noticeIssuesMessages.noticeNotFailed(noticeId, notice.status),
      )
    }

    const context = await this.loadNoticeContext([notice])
    const delivery = context.deliveries.get(notice.id)

    if (delivery) {
      const state = needsAction(delivery)
      if (state.inProgress) {
        throw new ConflictException(
          noticeIssuesMessages.deliveryInProgress(delivery.id),
        )
      }
      if (state.reconcilable) {
        throw new ConflictException(
          noticeIssuesMessages.deliveryNeedsReconciling(delivery.id),
        )
      }
    }

    // A receipt, or a notice whose document is filed in One, has no email to
    // fall back on. Queued while the mailbox is closed, it would only wait,
    // off the page and the daily alert, so it is refused as the page does.
    if (mailboxOnly(notice, delivery)) {
      const companyId = context.filingCompany.get(notice.reportId)
      const open = companyId
        ? await this.mailboxDeliveryService.isMailboxOpenFor(companyId)
        : isMailboxDeliveryEnabled()
      if (!open) {
        throw new ConflictException(
          noticeIssuesMessages.mailboxClosed(noticeId),
        )
      }
    }

    if (delivery) {
      const state = needsAction(delivery)
      if (state.exhausted) {
        await this.rearm(delivery, actor)
      }
    }

    await this.redrive(notice.id, NoticeOutboxStatusEnum.FAILED)

    this.logger.info(`Notice ${noticeId} retried by user ${actor.id}`, {
      context: LOGGING_CONTEXT,
      noticeId,
      deliveryId: delivery?.id,
      userId: actor.id,
    })
  }

  async reconcileDelivery(
    deliveryId: string,
    dto: ReconcileDeliveryDto,
    actor: NoticeIssueActor,
  ): Promise<void> {
    const delivery = await this.deliveryModel.findByPk(deliveryId)
    if (!delivery) {
      throw new NotFoundException(
        noticeIssuesMessages.deliveryNotFound(deliveryId),
      )
    }

    const state = needsAction(delivery)
    if (state.inProgress) {
      throw new ConflictException(
        noticeIssuesMessages.deliveryInProgress(deliveryId),
      )
    }
    if (!state.reconcilable) {
      throw new ConflictException(
        noticeIssuesMessages.deliveryNeedsNoReconciling(
          deliveryId,
          delivery.status,
        ),
      )
    }

    const documentItemId =
      delivery.oneDocumentItemId ?? dto.documentItemId ?? null
    // The SENT CHECK needs a document; a sent document exists in One, so a
    // person can find its ItemID. Never made up.
    if (dto.outcome === 'SENT' && !documentItemId) {
      throw new BadRequestException(
        noticeIssuesMessages.documentIdRequired(deliveryId),
      )
    }
    // One confirmed the send after the row went UNCERTAIN: it was sent,
    // whatever the person believes.
    if (dto.outcome === 'NOT_SENT' && delivery.sentAt) {
      throw new ConflictException(
        noticeIssuesMessages.sentConfirmedByOne(deliveryId),
      )
    }

    // The write, and its guards, belong to the mailbox-delivery module.
    const updated = await this.mailboxDeliveryService.settleUncertain(
      delivery.id,
      {
        status: delivery.status,
        inFlightStep: delivery.inFlightStep,
        oneDocumentItemId: delivery.oneDocumentItemId,
        sentAt: delivery.sentAt,
      },
      dto.outcome,
      documentItemId,
      auditNote('Reconciled', actor),
    )

    if (!updated) {
      throw new ConflictException(
        noticeIssuesMessages.deliveryChanged(deliveryId),
      )
    }

    // Nothing else moves a company message's recipient off
    // MAILBOX_UNCONFIRMED (a retry reads the delivery again, but takes only
    // FAILED rows), so it is settled here, with its timeline entry under the
    // person who checked One. Its key's discriminator is the batch id.
    //
    // The delivery is settled already and cannot be reconciled again, so a
    // failure here must not turn the request into an error that invites a
    // retry the route would refuse: it is logged for a person to fix by hand.
    if (delivery.kind === MailboxDeliveryKindEnum.COMPANY_MESSAGE) {
      try {
        await this.companyEmailService.settleReconciledMailbox(
          discriminatorFromKey(delivery.idempotencyKey),
          delivery.companyId,
          dto.outcome,
          actor.id,
        )
      } catch (error) {
        this.logger.error(
          `Mailbox delivery ${deliveryId} reconciled, but its company message recipient was not settled`,
          {
            context: LOGGING_CONTEXT,
            deliveryId,
            companyId: delivery.companyId,
            errorMessage:
              error instanceof Error ? error.message : String(error),
          },
        )
      }
    }

    // Its notice resumes the delivery by its key: a SENT one is recorded DONE
    // without a second letter, a NOT_SENT one goes again. A reminder has no
    // notice; the reminder task calls its key on its next run.
    const noticeKind = noticeKindForMailboxKind(delivery.kind)
    if (noticeKind) {
      const notice = await this.noticeModel.findOne({
        where: {
          reportId: discriminatorFromKey(delivery.idempotencyKey),
          kind: noticeKind,
          status: NoticeOutboxStatusEnum.FAILED,
        },
      })
      if (notice) {
        await this.redrive(notice.id, NoticeOutboxStatusEnum.FAILED)
      }
    }

    this.logger.info(
      `Mailbox delivery ${deliveryId} reconciled as ${dto.outcome} by user ${actor.id}`,
      {
        context: LOGGING_CONTEXT,
        deliveryId,
        outcome: dto.outcome,
        userId: actor.id,
      },
    )
  }

  /** The "Exhausted rows" re-arm, in the mailbox-delivery module. */
  private async rearm(
    delivery: MailboxDeliveryModel,
    actor: NoticeIssueActor,
  ): Promise<void> {
    const updated = await this.mailboxDeliveryService.rearmExhausted(
      delivery.id,
      delivery.status,
      auditNote('Re-armed', actor),
    )
    if (!updated) {
      throw new ConflictException(
        noticeIssuesMessages.deliveryChanged(delivery.id),
      )
    }
  }

  /**
   * Back to the state the row was born in. Three CHECKs tie `processed_at`
   * and `channel` to `status`; a FAILED row has no channel, and clearing
   * `last_attempt_at` lets the next run pick it at once.
   */
  private async redrive(
    noticeId: string,
    from: NoticeOutboxStatusEnum,
  ): Promise<void> {
    const [updated] = await this.noticeModel.update(
      {
        status: NoticeOutboxStatusEnum.PENDING,
        processedAt: null,
        channel: null,
        attempts: 0,
        lastAttemptAt: null,
        lastError: null,
      },
      { where: { id: noticeId, status: from }, transaction: null },
    )
    if (updated === 0) {
      throw new ConflictException(noticeIssuesMessages.noticeChanged(noticeId))
    }
  }

  /** Each notice's report, filing company and mailbox delivery. */
  private async loadNoticeContext(notices: NoticeOutboxModel[]): Promise<{
    reports: Map<string, ReportModel>
    filingCompany: Map<string, string>
    companyIds: string[]
    deliveries: Map<string, MailboxDeliveryModel>
  }> {
    const reportIds = [...new Set(notices.map((n) => n.reportId))]
    if (reportIds.length === 0) {
      return {
        reports: new Map(),
        filingCompany: new Map(),
        companyIds: [],
        deliveries: new Map(),
      }
    }

    const reports = await this.reportModel.findAll({
      where: { id: reportIds },
      attributes: ['id', 'type', 'identifier'],
    })
    const filings = await this.companyReportModel.findAll({
      where: { reportId: reportIds, parentCompanyId: null },
      attributes: ['reportId', 'companyId'],
    })

    const reportById = new Map(reports.map((r) => [r.id, r]))
    const filingCompany = new Map(filings.map((f) => [f.reportId, f.companyId]))

    // The key the dispatcher builds for the notice (`sendToMailbox`).
    const keyByNotice = new Map<string, string>()
    for (const notice of notices) {
      const report = reportById.get(notice.reportId)
      const companyId = filingCompany.get(notice.reportId)
      if (!report || !companyId) continue
      keyByNotice.set(
        notice.id,
        buildMailboxDeliveryIdempotencyKey({
          kind: NOTICE_MAILBOX_KINDS[notice.kind][report.type],
          companyId,
          discriminator: report.id,
        }),
      )
    }

    const deliveryRows = keyByNotice.size
      ? await this.deliveryModel.findAll({
          where: { idempotencyKey: [...new Set(keyByNotice.values())] },
        })
      : []
    const deliveryByKey = new Map(
      deliveryRows.map((d) => [d.idempotencyKey, d]),
    )
    const deliveries = new Map<string, MailboxDeliveryModel>()
    for (const [noticeId, key] of keyByNotice) {
      const delivery = deliveryByKey.get(key)
      if (delivery) deliveries.set(noticeId, delivery)
    }

    return {
      reports: reportById,
      filingCompany,
      companyIds: [...new Set(filingCompany.values())],
      deliveries,
    }
  }

  private async companyNames(ids: string[]): Promise<Map<string, string>> {
    const companies = await this.companies(ids)
    return new Map([...companies].map(([id, c]) => [id, c.name]))
  }

  /** Name and kennitala by id. The kennitala stays here: it is never returned. */
  private async companies(
    ids: string[],
  ): Promise<Map<string, { name: string; nationalId: string }>> {
    const unique = [...new Set(ids)]
    if (unique.length === 0) return new Map()
    const companies = await this.companyModel.findAll({
      where: { id: unique },
      attributes: ['id', 'name', 'nationalId'],
    })
    return new Map(
      companies.map((c) => [c.id, { name: c.name, nationalId: c.nationalId }]),
    )
  }
}

/**
 * The shared rule (`classifyDelivery`), plus what the page acts on.
 *
 * An exhausted row that holds a filed but unsent document is reconciled too,
 * not re-armed: its send may well have reached the mailbox with a repeat
 * answer the client did not recognise as one, and re-arming it would only buy
 * more of the same answer. A person checks One and settles it SENT, or NOT
 * SENT, which keeps the document and resets the attempts like a re-arm.
 */
function needsAction(row: MailboxDeliveryModel): {
  exhausted: boolean
  needsReconciling: boolean
  reconcilable: boolean
  inProgress: boolean
} {
  const state = classifyDelivery(row)
  const filedNotSent = Boolean(row.oneDocumentItemId) && !row.sentAt
  const needsReconciling =
    row.status === MailboxDeliveryStatusEnum.UNCERTAIN ||
    state.interrupted ||
    (state.exhausted && filedNotSent)
  return {
    exhausted: state.exhausted,
    inProgress: state.inProgress,
    needsReconciling,
    // Also any filed, unsent document not being worked on. Its owner may have
    // given up on it (a notice no longer owed, whose retry would only give
    // up again), and sending it again or marking it sent are both safe:
    // island.is answers a repeat as already sent.
    reconcilable: !state.inProgress && (needsReconciling || filedNotSent),
  }
}

/**
 * The letter can go only through the mailbox: a receipt, or a notice whose
 * document is filed in One and not sent, which the dispatcher finishes there
 * rather than emailing.
 */
function mailboxOnly(
  row: NoticeOutboxModel,
  delivery: MailboxDeliveryModel | undefined,
): boolean {
  return (
    row.kind === NoticeOutboxKindEnum.REPORT_SUBMITTED ||
    (Boolean(delivery?.oneDocumentItemId) && !delivery?.sentAt)
  )
}

type Standing = Pick<NoticeIssueRowDto, 'status' | 'action'>

/**
 * A delivery's tag and act, before its owner's own state counts: one mid-call
 * is left alone, one that may have reached One is reconciled. Otherwise the
 * owner decides (`otherwise`).
 */
function deliveryStanding(
  delivery: MailboxDeliveryModel | undefined,
  ...otherwise: [NoticeIssueStatusEnum, NoticeIssueActionEnum | null]
): Standing {
  const state = delivery ? needsAction(delivery) : null
  if (state?.inProgress) {
    return { status: NoticeIssueStatusEnum.IN_PROGRESS, action: null }
  }
  if (state?.needsReconciling) {
    return {
      status: NoticeIssueStatusEnum.UNCERTAIN,
      action: NoticeIssueActionEnum.RECONCILE,
    }
  }
  const [status, action] = otherwise
  return { status, action }
}

/**
 * A notice's tag and act. Its delivery decides first, whatever the notice
 * says (the dispatcher holds such a notice until it is reconciled). Then a
 * FAILED notice is retried and an overdue one waits.
 */
function noticeStanding(
  status: NoticeOutboxStatusEnum,
  delivery: MailboxDeliveryModel | undefined,
): Standing {
  if (status !== NoticeOutboxStatusEnum.FAILED) {
    return deliveryStanding(delivery, NoticeIssueStatusEnum.HELD, null)
  }
  // A FAILED notice with a document in One is settled against One, not
  // retried: a retry of one no longer owed gives up again every time.
  if (delivery && needsAction(delivery).reconcilable) {
    return {
      status: NoticeIssueStatusEnum.UNCERTAIN,
      action: NoticeIssueActionEnum.RECONCILE,
    }
  }
  return deliveryStanding(
    delivery,
    NoticeIssueStatusEnum.FAILED,
    NoticeIssueActionEnum.RETRY,
  )
}

/**
 * Which way a notice's letter went, or goes. `notice_outbox.channel` is
 * cleared on a FAILED row, so it is read off the reason the dispatcher gave,
 * which names the path it took:
 *
 * - a receipt: the mailbox, the only way it ever goes;
 * - a mailbox reason (uncertain, attempts used, waiting for One, …): the
 *   mailbox;
 * - no recipient: the email, which had no address;
 * - a delivery mid-call or in doubt: the mailbox;
 * - `send failed`: the email, unless the delivery got a document into One
 *   (the mailbox closing between the check and the call fails it the same
 *   way);
 * - anything else (held before sending, or no reason): the way it goes now.
 */
function noticeChannel(
  row: NoticeOutboxModel,
  reason: NoticeReasonEnum | null,
  delivery: MailboxDeliveryModel | undefined,
  mailboxOpen: boolean,
): NoticeIssueChannelEnum {
  if (row.kind === NoticeOutboxKindEnum.REPORT_SUBMITTED) {
    return NoticeIssueChannelEnum.MAILBOX
  }
  if (reason && MAILBOX_REASONS.has(reason)) {
    return NoticeIssueChannelEnum.MAILBOX
  }
  if (reason === NoticeReasonEnum.NO_RECIPIENT) {
    return NoticeIssueChannelEnum.EMAIL
  }
  // `send failed` is also written when the mailbox call throws, so a
  // delivery mid-call or in doubt says where it went.
  const state = delivery ? needsAction(delivery) : null
  if (state?.inProgress || state?.needsReconciling) {
    return NoticeIssueChannelEnum.MAILBOX
  }
  if (reason === NoticeReasonEnum.SEND_FAILED) {
    return delivery?.oneDocumentItemId || delivery?.sentAt
      ? NoticeIssueChannelEnum.MAILBOX
      : NoticeIssueChannelEnum.EMAIL
  }
  return mailboxOpen
    ? NoticeIssueChannelEnum.MAILBOX
    : NoticeIssueChannelEnum.EMAIL
}

type ReminderKind =
  | MailboxDeliveryKindEnum.SALARY_REPORT_DEADLINE_REMINDER
  | MailboxDeliveryKindEnum.EQUALITY_REPORT_DEADLINE_REMINDER

const NOTICE_ISSUE_KIND: Record<NoticeOutboxKindEnum, NoticeIssueKindEnum> = {
  [NoticeOutboxKindEnum.REPORT_SUBMITTED]: NoticeIssueKindEnum.REPORT_SUBMITTED,
  [NoticeOutboxKindEnum.REPORT_APPROVED]: NoticeIssueKindEnum.REPORT_APPROVED,
  [NoticeOutboxKindEnum.REPORT_DENIED]: NoticeIssueKindEnum.REPORT_DENIED,
}

const REMINDER_ISSUE_KIND: Record<ReminderKind, NoticeIssueKindEnum> = {
  [MailboxDeliveryKindEnum.SALARY_REPORT_DEADLINE_REMINDER]:
    NoticeIssueKindEnum.SALARY_REPORT_DEADLINE_REMINDER,
  [MailboxDeliveryKindEnum.EQUALITY_REPORT_DEADLINE_REMINDER]:
    NoticeIssueKindEnum.EQUALITY_REPORT_DEADLINE_REMINDER,
}

/** The order the enum is declared in: rows needing a person first. */
const STATUS_ORDER = Object.values(NoticeIssueStatusEnum)

/** By status, then oldest first; a row with no date last in its status. */
function byStanding(a: NoticeIssueRowDto, b: NoticeIssueRowDto): number {
  const byStatus =
    STATUS_ORDER.indexOf(a.status) - STATUS_ORDER.indexOf(b.status)
  if (byStatus !== 0) return byStatus
  if (!a.date || !b.date) return Number(!a.date) - Number(!b.date)
  return new Date(a.date).getTime() - new Date(b.date).getTime()
}

/**
 * Which call is in doubt, for a person checking One, read as the README's
 * "Reconciling an UNCERTAIN row" does: a marker names it; otherwise no saved
 * document means CreateDocument, a saved one the send.
 */
function uncertainStep(row: MailboxDeliveryModel): MailboxDeliveryStepEnum {
  if (row.inFlightStep) return row.inFlightStep
  return row.oneDocumentItemId
    ? MailboxDeliveryStepEnum.SEND_DOC_TO_ISLAND_IS
    : MailboxDeliveryStepEnum.CREATE_DOCUMENT
}

function toDeliveryDto(row: MailboxDeliveryModel): NoticeIssueDeliveryDto {
  const state = needsAction(row)
  return {
    id: row.id,
    kind: row.kind,
    status: row.status,
    attempts: row.attempts,
    exhausted: state.exhausted,
    needsReconciling: state.needsReconciling,
    inProgress: state.inProgress,
    uncertainStep: state.needsReconciling ? uncertainStep(row) : null,
    oneCaseNumber: row.oneCaseNumber,
    oneDocumentItemId: row.oneDocumentItemId,
    lastErrorNumber: row.lastErrorNumber,
    lastAttemptAt: row.lastAttemptAt,
    sentAt: row.sentAt,
  }
}

/**
 * A key ends in its discriminator, upper-cased
 * (`buildMailboxDeliveryIdempotencyKey`): a notice's report id, a company
 * message's batch id.
 */
function discriminatorFromKey(key: string): string {
  return key.slice(key.lastIndexOf(':') + 1).toLowerCase()
}

function auditNote(action: string, actor: NoticeIssueActor): string {
  const date = new Date().toISOString().slice(0, 10)
  return `${action} by ${actor.name} (${actor.id}) on ${date}`
}
