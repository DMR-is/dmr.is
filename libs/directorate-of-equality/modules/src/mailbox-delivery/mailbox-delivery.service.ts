import { createHash, randomUUID } from 'crypto'
import { literal, Op, WhereOptions } from 'sequelize'

import {
  ConflictException,
  Inject,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common'
import { InjectModel } from '@nestjs/sequelize'

import {
  IOneSystemsService,
  isDefinitiveOneSystemsFailure,
  isOneSystemsError,
  OneSystemsCreateCaseResult,
  type OneSystemsOperation,
  oneSystemsTimeoutMs,
  toLoggableErrorNumber,
} from '@dmr.is/clients-onesystems'
import { type Logger, LOGGER_PROVIDER } from '@dmr.is/logging'

import { CompanyModel } from '../company/models/company.model'
import { MAILBOX_ALLOWLIST_CONFIG_KEY } from '../config/config.constants'
import {
  type MailboxAllowlist,
  mailboxAllowlistAllows,
  parseMailboxAllowlist,
} from '../config/lib/mailbox-allowlist'
import { ConfigModel } from '../config/models/config.model'
import {
  MailboxDeliveryKindEnum,
  MailboxDeliveryStatusEnum,
  MailboxDeliveryStepEnum,
} from './models/mailbox-delivery.enums'
import { MailboxDeliveryModel } from './models/mailbox-delivery.model'
import {
  buildMailboxDeliveryIdempotencyKey,
  mailboxDeliveryIdempotencyKeyPrefix,
} from './mailbox-delivery.idempotency-key'
import {
  isKindConfigured,
  MAILBOX_DELIVERY_KIND_CONFIGS,
  MAILBOX_DELIVERY_KINDS_IN_USE,
  MailboxDeliveryKindConfig,
  type MailboxDeliveryKindConfigs,
  resolveKindConfig,
} from './mailbox-delivery.kinds'
import {
  DeliverToMailboxInput,
  DeliverToMailboxResult,
  IMailboxDeliveryService,
  isMailboxDeliveryEnabled,
  type MailboxDeliveryState,
  type MailboxDeliveryUnsettledStatus,
  type MailboxOpenTest,
  type SettleUncertainRead,
  type StuckMailboxDelivery,
  type StuckMailboxDeliveryReason,
} from './mailbox-delivery.service.interface'

const LOGGING_CONTEXT = 'MailboxDeliveryService'

const MINUTE_MS = 60_000

/**
 * The longest one call to One can hold a row, derived from the client's own
 * timeouts. A call is a lazy Login and the action; a 401 then costs a second
 * Login and one retried action, each with its own full timeout. The 401 can
 * arrive at the very end of the first action's timeout, so the worst case is
 * 2 x (Login + action) for the slowest action. CreateDocument and
 * SendDocToIslandIs both get 120s, and both still retry once on the JwtBearer
 * challenge: 2 x (30s + 120s) = 5 min. CreateCase's is 2 x (30s + 30s).
 * A timeout is never retried, so nothing is longer.
 */
export const MAILBOX_DELIVERY_SLOWEST_CALL_MS =
  2 *
  (oneSystemsTimeoutMs('Login') +
    Math.max(
      oneSystemsTimeoutMs('CreateCase'),
      oneSystemsTimeoutMs('CreateDocument'),
      oneSystemsTimeoutMs('SendDocToIslandIs'),
    ))

/**
 * Headroom over {@link MAILBOX_DELIVERY_SLOWEST_CALL_MS} for the work between
 * two marker writes that is not a call to One: the PDF render and the state
 * writes around it.
 */
const LEASE_MARGIN_MS = 2 * MINUTE_MS

/**
 * How long a claim on a row lasts: the slowest call plus the margin, rounded
 * up to whole minutes (7 with today's timeouts). It is renewed each time a
 * marker is written, so it only has to cover one call to One, or the claim's
 * CreateCase and the render before the first marker. A lease shorter than a
 * call lets another worker take the row mid-call: mid-CreateDocument it marks
 * it UNCERTAIN, mid-send it sends again.
 */
export const MAILBOX_DELIVERY_LEASE_MINUTES = Math.ceil(
  (MAILBOX_DELIVERY_SLOWEST_CALL_MS + LEASE_MARGIN_MS) / MINUTE_MS,
)

/**
 * How many times a row may be claimed before `deliverToMailbox` stops trying
 * it. Every claim counts, whatever it then does, except one whose Login
 * failed: that attempt is handed back (`releaseUnattempted`), since One was
 * never reached.
 *
 * Without a cap a FAILED row is retried forever. CreateCase is repeated on any
 * failure (One finds-or-creates the case by `IDNumber` + `CaseType`, OneSystems,
 * 29 Sep 2026), so a permanent rejection (a case template One does not know, a
 * recipient One refuses) would retry on every call. Five is enough to ride out
 * a brief outage and few enough to bound that.
 *
 * An exhausted row is left as it is and reported as `ATTEMPTS_EXHAUSTED`. A
 * person fixes the cause and re-arms it by resetting `attempts` (see the
 * module README). A row whose last claim died mid-CreateDocument is still
 * claimed, so its marker turns it UNCERTAIN without a call to One. A send
 * marker gets no such pass: the resumed send is an attempt like any other,
 * and a row out of attempts with one is reported exhausted.
 */
export const MAILBOX_DELIVERY_MAX_ATTEMPTS = 5

/**
 * How long a failed Login is trusted before the next delivery tries again.
 * Short enough that a fixed password is picked up within the dispatcher's next
 * run or two, long enough to keep a wrong one from being sent every few
 * seconds.
 */
export const LOGIN_RETRY_AFTER_MS = 60_000

/** How long a failed connection check is answered again without a Login. */
export const CHECK_RETRY_AFTER_MS = 30_000

/**
 * `last_error` is for a person reconciling the row. It may hold One's own
 * `ErrorMessage`, which can echo the recipient's details, so it is kept short.
 */
const MAX_ERROR_LENGTH = 500

/** Evaluated by Postgres, so every worker compares leases on one clock. */
const NOW = literal('CURRENT_TIMESTAMP')
const LEASE_EXPIRY = literal(
  `CURRENT_TIMESTAMP + INTERVAL '${MAILBOX_DELIVERY_LEASE_MINUTES} minutes'`,
)

/** The OR branches of "no live lease is on the row". */
const LEASE_FREE = [
  { leaseExpiresAt: null },
  { leaseExpiresAt: { [Op.lt]: NOW } },
]

/** Statuses no claim ever takes. */
const SETTLED_STATUSES = [
  MailboxDeliveryStatusEnum.SENT,
  MailboxDeliveryStatusEnum.UNCERTAIN,
]

/**
 * What an interrupted or unclear call of each marked step means, decided per
 * step so a new step cannot be added without deciding it:
 * - `UNCERTAIN`: repeating the call could file a second copy, so an unclear
 *   outcome needs a person. CreateDocument.
 * - `RESUME`: the call is safe to repeat, so its marker is resumed and its
 *   failures are retryable. SendDocToIslandIs: island.is answers a repeat of
 *   the same document as already in the mailbox (OneSystems, 26 Nov 2026).
 */
const ON_INTERRUPTED = {
  [MailboxDeliveryStepEnum.CREATE_DOCUMENT]: 'UNCERTAIN',
  [MailboxDeliveryStepEnum.SEND_DOC_TO_ISLAND_IS]: 'RESUME',
} as const satisfies Record<MailboxDeliveryStepEnum, 'UNCERTAIN' | 'RESUME'>

const stepsThat = (outcome: 'UNCERTAIN' | 'RESUME') =>
  Object.values(MailboxDeliveryStepEnum).filter(
    (step) => ON_INTERRUPTED[step] === outcome,
  )

/** The marked steps whose interruption needs a person. */
const UNCERTAIN_STEPS = stepsThat('UNCERTAIN')
/** The marked steps the next claim resumes. */
const RESUMABLE_STEPS = stepsThat('RESUME')

/** Whether `step`'s marker, or its unclear outcome, needs a person. */
function isUncertainStep(
  step: MailboxDeliveryStepEnum | null | undefined,
): step is MailboxDeliveryStepEnum {
  return !!step && ON_INTERRUPTED[step] === 'UNCERTAIN'
}

/** Whether `step`'s marker, found at claim time, is resumed. */
function isResumableStep(
  step: MailboxDeliveryStepEnum | null | undefined,
): step is MailboxDeliveryStepEnum {
  return !!step && ON_INTERRUPTED[step] === 'RESUME'
}

/**
 * No marker a person must look at: none, or a resumable one, which the next
 * claim resumes and which counts towards the attempts cap like no marker.
 */
const NO_UNCERTAIN_MARKER: WhereOptions<MailboxDeliveryModel> = {
  [Op.or]: [
    { inFlightStep: null },
    { inFlightStep: { [Op.in]: RESUMABLE_STEPS } },
  ],
}

/**
 * The rows that need a person, one filter per reason. A row matches at most
 * one: UNCERTAIN is settled, and an exhausted row has no CreateDocument
 * marker. A lapsed send marker with attempts left needs nobody: the next call
 * with its key sends again. Out of attempts it is exhausted like any other.
 */
const STUCK_WHERE: Record<
  StuckMailboxDeliveryReason,
  WhereOptions<MailboxDeliveryModel>
> = {
  UNCERTAIN: { status: MailboxDeliveryStatusEnum.UNCERTAIN },
  INTERRUPTED: {
    status: { [Op.notIn]: SETTLED_STATUSES },
    inFlightStep: { [Op.in]: UNCERTAIN_STEPS },
    [Op.or]: LEASE_FREE,
  },
  // The same test as `findExhausted`: a row whose last attempt still holds its
  // lease is not stuck yet.
  ATTEMPTS_EXHAUSTED: {
    status: { [Op.notIn]: SETTLED_STATUSES },
    attempts: { [Op.gte]: MAILBOX_DELIVERY_MAX_ATTEMPTS },
    [Op.and]: [NO_UNCERTAIN_MARKER, { [Op.or]: LEASE_FREE }],
  },
}

/**
 * The column that says a step's result is saved. For the send it is `sentAt`,
 * never `islandIsDocumentId`: One may confirm a send without a `DocumentId`,
 * so a SENT row can have a NULL `island_is_document_id`.
 */
const SAVED_WHEN_SET = {
  [MailboxDeliveryStepEnum.CREATE_DOCUMENT]: 'oneDocumentItemId',
  [MailboxDeliveryStepEnum.SEND_DOC_TO_ISLAND_IS]: 'sentAt',
} as const satisfies Record<MailboxDeliveryStepEnum, keyof MailboxDeliveryModel>

const STEP_OPERATION = {
  [MailboxDeliveryStepEnum.CREATE_DOCUMENT]: 'CreateDocument',
  [MailboxDeliveryStepEnum.SEND_DOC_TO_ISLAND_IS]: 'SendDocToIslandIs',
} as const satisfies Record<MailboxDeliveryStepEnum, OneSystemsOperation>

type StepResult =
  | { oneDocumentItemId: string }
  | { islandIsDocumentId: string | null; sentAt: Date }

type DeliveryCompany = Pick<
  CompanyModel,
  'id' | 'name' | 'nationalId' | 'quarantined'
>

/**
 * Delivers notices to island.is mailboxes through One, resumably.
 *
 * ⚠️ Every query passes `transaction: null`. That takes it out of the ambient
 * CLS transaction and makes it an autocommitted statement of its own. A
 * caller's rollback must not erase the record of a case, document or send One
 * has already made, or the next attempt would make it again. Do not put these
 * writes in a `sequelize.transaction()` of their own either: under CLS that is
 * a second connection with a real COMMIT, not a nested savepoint.
 *
 * Resume is driven by the saved ids and `sent_at`, not by `status`:
 * - CreateCase finds-or-creates the case (OneSystems, 29 Sep 2026), so
 *   repeating it is harmless and it has no marker. Any failure of it leaves
 *   the row FAILED (retryable). A case id that loses the race to be saved is
 *   logged.
 * - CreateDocument is not safe to repeat: it would file a second copy. It
 *   is preceded by an `in_flight_step` marker. A failure that
 *   `isDefinitiveOneSystemsFailure` says never reached the action leaves the
 *   row FAILED; anything else leaves it UNCERTAIN, which nothing retries. A
 *   marker still set when the row is next claimed means the process died
 *   mid-call, and the row becomes UNCERTAIN then.
 * - SendDocToIslandIs is safe to repeat with the same document `ItemID`:
 *   island.is answers a repeat with "Færsla þegar skráð.", which resolves as
 *   SENT, and `Success: false` means the mailbox did not take the document
 *   (OneSystems, 26 Nov 2026). So every failure of the send leaves the row
 *   FAILED, and a send marker found at claim time is resumed, not marked
 *   UNCERTAIN. The marker is still written, to renew the lease and to show
 *   the step in flight.
 * - Each id One returns is logged the moment the call returns, then written
 *   only while the step's result is unsaved (`one_document_item_id` /
 *   `sent_at` IS NULL), without requiring the lease, so an id One returned is
 *   saved even after the lease lapsed and is never overwritten by a second
 *   one. The write never moves a row out of UNCERTAIN: a person has been told
 *   to check One, and the saved id is their evidence.
 * - A row is claimed at most `MAILBOX_DELIVERY_MAX_ATTEMPTS` times. After
 *   that it is reported as `skipped: 'ATTEMPTS_EXHAUSTED'` and makes no call
 *   until a person resets `attempts`.
 * - Login is checked before a row is written or claimed. While it fails (a
 *   wrong password or URL, One down) every call answers UNAVAILABLE and
 *   spends nothing, so an outage ends with every notice still deliverable.
 */
@Injectable()
export class MailboxDeliveryService implements IMailboxDeliveryService {
  /**
   * The kinds already logged as unconfigured by this process. The dispatcher
   * asks every minute, up to a batch of rows each time, so logging every
   * answer at error would bury the alerting in one line repeated. Once per
   * kind per process is enough: the boot check and the daily alert name the
   * kind again.
   */
  private readonly unconfiguredKindsLogged = new Set<MailboxDeliveryKindEnum>()

  /**
   * The last Login failure, until `LOGIN_RETRY_AFTER_MS` after it. A failed
   * Login is not cached by the client, so without this every delivery would
   * send its own Login: twenty a minute from the dispatcher alone, which
   * could lock out One's service account and, with One down, wait out the
   * Login timeout each time. While it holds, `checkLogin` answers UNAVAILABLE
   * without a request. It also keeps the outage to one error line per reason,
   * and one info line when it ends.
   */
  private loginFailure: { reason: string; retryAfter: number } | null = null

  /** The last failed `checkConnection`, answered again within its window. */
  private lastFailedCheck: { at: number; reason: string | null } | null = null

  constructor(
    @Inject(LOGGER_PROVIDER) private readonly logger: Logger,
    @InjectModel(MailboxDeliveryModel)
    private readonly deliveryModel: typeof MailboxDeliveryModel,
    @InjectModel(CompanyModel)
    private readonly companyModel: typeof CompanyModel,
    @InjectModel(ConfigModel)
    private readonly configModel: typeof ConfigModel,
    @Inject(IOneSystemsService)
    private readonly oneSystems: IOneSystemsService,
    @Inject(MAILBOX_DELIVERY_KIND_CONFIGS)
    private readonly kindConfigs: MailboxDeliveryKindConfigs,
  ) {}

  async deliverToMailbox(
    input: DeliverToMailboxInput,
  ): Promise<DeliverToMailboxResult> {
    // Before the kill switch too, so a caller's malformed key fails in every
    // environment, not first on the day delivery is switched on.
    assertCanonicalKey(input, input.companyId.toLowerCase())

    if (!isMailboxDeliveryEnabled()) {
      return { status: 'DISABLED' }
    }

    // Before any write or call, so a kind without a case template never
    // leaves a half-started delivery behind. A result, not a throw: a throw
    // is a failed attempt to every caller, and the flag going on before the
    // templates are confirmed would spend every notice's attempts.
    if (!isKindConfigured(input.kind, this.kindConfigs)) {
      return this.unconfiguredResult(input)
    }
    const config = resolveKindConfig(input.kind, this.kindConfigs)

    // UUIDs compare case-insensitively in Postgres; lowercase it to match the
    // id the key was checked against above.
    const companyId = input.companyId.toLowerCase()
    const company = await this.companyModel.findOne({
      where: { id: companyId },
      attributes: ['id', 'name', 'nationalId', 'quarantined'],
      transaction: null,
    })
    if (!company) {
      throw new NotFoundException(`Company ${companyId} not found`)
    }

    // Again against the id the DB handed back, which is the one stored.
    assertCanonicalKey(input, company.id)

    // A company outside the allowlist is treated as though the flag were off.
    // Callers check `isMailboxOpenFor` first; this covers the row changing
    // between their check and this call.
    if (
      !mailboxAllowlistAllows(await this.mailboxAllowlist(), company.nationalId)
    ) {
      this.logger.warn(
        `Not delivering ${input.kind} to company ${company.id}: it is not on the mailbox allowlist`,
        { context: LOGGING_CONTEXT, companyId: company.id, kind: input.kind },
      )
      return { status: 'DISABLED' }
    }

    // Quarantine halts every outbound touchpoint (`CompanyService
    // .updateQuarantine`). Checked before the row, so nothing is written for a
    // company nobody may contact; a delivery already under way stops where it
    // is and resumes by its key once the quarantine is lifted.
    if (company.quarantined) {
      this.logger.warn(
        `Not delivering ${input.kind} to company ${company.id}: it is quarantined`,
        { context: LOGGING_CONTEXT, companyId: company.id, kind: input.kind },
      )
      return { status: 'QUARANTINED' }
    }

    // Before any write or claim, like the case template: a wrong password or
    // URL, or One being down, is a fault of the environment, not of this
    // notice. Spending its attempts on it would give up every notice within
    // minutes, each then needing a person to re-arm it.
    const unavailable = await this.checkLogin()
    if (unavailable) {
      return this.unavailableResult(input, unavailable)
    }

    const row = await this.findOrInsert(input, company)

    const settled = this.settledResult(row)
    if (settled) {
      return settled
    }

    const leaseToken = randomUUID()
    const claimed = await this.claim(row.id, leaseToken)
    if (!claimed) {
      const exhausted = await this.findExhausted(row.id)
      if (exhausted) {
        this.logger.error(
          `Mailbox delivery ${exhausted.id} has used all ${MAILBOX_DELIVERY_MAX_ATTEMPTS} attempts; not retried`,
          {
            context: LOGGING_CONTEXT,
            deliveryId: exhausted.id,
            attempts: exhausted.attempts,
          },
        )
        return {
          status: exhausted.status as MailboxDeliveryUnsettledStatus,
          deliveryId: exhausted.id,
          attempts: exhausted.attempts,
          skipped: 'ATTEMPTS_EXHAUSTED',
        }
      }

      // Someone else holds it, or it settled between the read and the claim.
      const current = await this.deliveryModel.findOne({
        where: { id: row.id },
        transaction: null,
      })
      return (
        (current && this.settledResult(current)) ?? {
          status: 'IN_PROGRESS',
          deliveryId: row.id,
        }
      )
    }

    if (isUncertainStep(claimed.inFlightStep)) {
      return this.markInterrupted(claimed, claimed.inFlightStep, leaseToken)
    }
    if (isResumableStep(claimed.inFlightStep)) {
      const settledMeanwhile = await this.resumeInterrupted(
        claimed,
        claimed.inFlightStep,
        leaseToken,
      )
      if (settledMeanwhile) {
        return settledMeanwhile
      }
    }

    return this.run(claimed, leaseToken, input, company, config)
  }

  async findDelivery(
    idempotencyKey: string,
  ): Promise<MailboxDeliveryState | null> {
    const row = await this.deliveryModel.findOne({
      where: { idempotencyKey },
      attributes: [
        'id',
        'status',
        'oneDocumentItemId',
        'sentAt',
        'attempts',
        'inFlightStep',
        'leaseExpiresAt',
      ],
      transaction: null,
    })
    if (!row) {
      return null
    }

    return {
      deliveryId: row.id,
      status: row.status,
      documentFiled: Boolean(row.oneDocumentItemId),
      sent: Boolean(row.sentAt),
      ...classifyDelivery(row),
    }
  }

  async rearmExhausted(
    id: string,
    readStatus: MailboxDeliveryStatusEnum,
    note: string,
  ): Promise<boolean> {
    const [count] = await this.deliveryModel.update(
      { attempts: 0, lastError: note },
      {
        where: {
          [Op.and]: [
            { id, status: readStatus },
            STUCK_WHERE.ATTEMPTS_EXHAUSTED,
          ],
        },
        transaction: null,
      },
    )
    return count > 0
  }

  async settleUncertain(
    id: string,
    read: SettleUncertainRead,
    outcome: 'SENT' | 'NOT_SENT',
    documentItemId: string | null,
    note: string,
  ): Promise<boolean> {
    // Matched on every column the decision rests on, as the README's SQL
    // does: a late reply can save a document id or `sent_at` into an
    // UNCERTAIN row without changing its status, and writing over either
    // would lose what One returned (a second document filed) or break the
    // sent CHECK. No live lease, on Postgres's clock as every claim is.
    const where = {
      [Op.and]: [
        {
          id,
          status: read.status,
          inFlightStep: read.inFlightStep,
          oneDocumentItemId: read.oneDocumentItemId,
          sentAt: read.sentAt,
        },
        { [Op.or]: LEASE_FREE },
      ],
    }
    const values =
      outcome === 'SENT'
        ? {
            status: MailboxDeliveryStatusEnum.SENT,
            oneDocumentItemId: documentItemId,
            sentAt: read.sentAt ?? new Date(),
            inFlightStep: null,
            leaseToken: null,
            leaseExpiresAt: null,
            lastError: `${note}: sent`,
          }
        : {
            status: MailboxDeliveryStatusEnum.FAILED,
            oneDocumentItemId: documentItemId,
            attempts: 0,
            inFlightStep: null,
            leaseToken: null,
            leaseExpiresAt: null,
            lastError: `${note}: ${documentItemId ? 'filed, not sent' : 'not sent'}`,
          }
    const [count] = await this.deliveryModel.update(values, {
      where,
      transaction: null,
    })
    return count > 0
  }

  async mailboxAllowlist(): Promise<MailboxAllowlist> {
    // On its own pool connection, like the company read in `deliverToMailbox`:
    // callers run inside the advisory lock's transaction, and a read error
    // there would abort it.
    const row = await this.configModel.findOne({
      where: { key: MAILBOX_ALLOWLIST_CONFIG_KEY, supersededAt: null },
      attributes: ['value'],
      transaction: null,
    })
    return parseMailboxAllowlist(row?.value)
  }

  async isMailboxOpenFor(companyId: string): Promise<boolean> {
    const test = await this.mailboxOpenTest()
    if (test.everyone !== null) {
      return test.everyone
    }

    const company = await this.companyModel.findOne({
      where: { id: companyId.toLowerCase() },
      attributes: ['id', 'nationalId'],
      transaction: null,
    })
    return test.allows(company?.nationalId)
  }

  async mailboxOpenTest(): Promise<MailboxOpenTest> {
    if (!isMailboxDeliveryEnabled()) {
      return { everyone: false, allows: () => false }
    }

    const allowlist = await this.mailboxAllowlist()
    if (allowlist.all) {
      return { everyone: true, allows: () => true }
    }
    if (allowlist.nationalIds.size === 0) {
      return { everyone: false, allows: () => false }
    }
    return {
      everyone: null,
      allows: (nationalId) => mailboxAllowlistAllows(allowlist, nationalId),
    }
  }

  unconfiguredKinds(): MailboxDeliveryKindEnum[] {
    return MAILBOX_DELIVERY_KINDS_IN_USE.filter(
      (kind) => !isKindConfigured(kind, this.kindConfigs),
    )
  }

  async countStuckDeliveries(
    kinds?: MailboxDeliveryKindEnum[],
  ): Promise<Record<StuckMailboxDeliveryReason, number>> {
    const count = (reason: StuckMailboxDeliveryReason) =>
      this.deliveryModel.count({
        where: kinds
          ? { [Op.and]: [STUCK_WHERE[reason], { kind: kinds }] }
          : STUCK_WHERE[reason],
        transaction: null,
      })
    // One after another: each takes its own pool connection.
    return {
      UNCERTAIN: await count('UNCERTAIN'),
      INTERRUPTED: await count('INTERRUPTED'),
      ATTEMPTS_EXHAUSTED: await count('ATTEMPTS_EXHAUSTED'),
    }
  }

  async findStuckDeliveries(
    limit: number,
    kinds?: MailboxDeliveryKindEnum[],
  ): Promise<StuckMailboxDelivery[]> {
    const rows = await this.deliveryModel.findAll({
      where: {
        ...(kinds ? { kind: kinds } : {}),
        [Op.or]: [
          STUCK_WHERE.UNCERTAIN,
          STUCK_WHERE.INTERRUPTED,
          STUCK_WHERE.ATTEMPTS_EXHAUSTED,
        ],
      },
      attributes: [
        'id',
        'kind',
        'companyId',
        'status',
        'attempts',
        'inFlightStep',
        'lastAttemptAt',
      ],
      order: [['lastAttemptAt', 'ASC']],
      limit,
      transaction: null,
    })

    return rows.map((row) => ({
      deliveryId: row.id,
      kind: row.kind,
      companyId: row.companyId,
      reason:
        row.status === MailboxDeliveryStatusEnum.UNCERTAIN
          ? 'UNCERTAIN'
          : isUncertainStep(row.inFlightStep)
            ? 'INTERRUPTED'
            : 'ATTEMPTS_EXHAUSTED',
      attempts: row.attempts,
      lastAttemptAt: row.lastAttemptAt,
    }))
  }

  /**
   * The answer for a kind with no case template. `UNCONFIGURED` only when no
   * delivery with this key has reached One, since a caller may then send the
   * notice another way (the reminder task emails it). A template that is
   * unset after a delivery started (a deploy that rolls back
   * `mailbox-delivery.kinds.ts`) must not get that notice emailed on top, so
   * a row that already reached One answers as it stands, with no write and no
   * call:
   * - SENT or UNCERTAIN, as `settledResult` says;
   * - `IN_PROGRESS` while its lease is live: a worker, perhaps on a container
   *   that still has the template, may be calling One right now;
   * - its own status with `skipped: 'UNCONFIGURED'` when it holds a filed
   *   document or the marker of a call that may have reached One. It resumes
   *   from its saved ids once the template is back.
   *
   * A row that got no further than CreateCase has nothing filed or sent, and
   * One finds-or-creates the case, so it answers `UNCONFIGURED`.
   */
  private async unconfiguredResult(
    input: DeliverToMailboxInput,
  ): Promise<DeliverToMailboxResult> {
    const started = await this.startedDeliveryResult(input, 'UNCONFIGURED')
    if (started) {
      return started
    }

    if (!this.unconfiguredKindsLogged.has(input.kind)) {
      this.unconfiguredKindsLogged.add(input.kind)
      this.logger.error(
        `Mailbox delivery kind ${input.kind} has no case template or island.is classification; nothing sent while ONESYSTEMS_ENABLED is on (logged once per kind until restart)`,
        { context: LOGGING_CONTEXT, kind: input.kind },
      )
    }
    return { status: 'UNCONFIGURED', kind: input.kind }
  }

  /**
   * The answer while One cannot be reached, by the same rule as
   * `unconfiguredResult`: top-level `UNAVAILABLE`, which lets the reminder
   * task email instead, only when no delivery with this key has reached One.
   * A row that is settled, in progress, or holds a filed document or a marker
   * answers as it stands (`skipped: 'UNAVAILABLE'`), so nobody emails a notice
   * One may already have sent, and the row resumes once Login works.
   */
  private async unavailableResult(
    input: DeliverToMailboxInput,
    unavailable: DeliverToMailboxResult,
  ): Promise<DeliverToMailboxResult> {
    return (
      (await this.startedDeliveryResult(input, 'UNAVAILABLE')) ?? unavailable
    )
  }

  /**
   * The answer for a delivery with this key that has got somewhere, read
   * with no write and no call, or null when there is none or it got no
   * further than CreateCase (nothing filed or sent, and One finds-or-creates
   * the case). See `unconfiguredResult`.
   */
  private async startedDeliveryResult(
    input: DeliverToMailboxInput,
    skipped: 'UNCONFIGURED' | 'UNAVAILABLE',
  ): Promise<DeliverToMailboxResult | null> {
    const row = await this.deliveryModel.findOne({
      where: { idempotencyKey: input.idempotencyKey },
      transaction: null,
    })
    if (!row) {
      return null
    }
    const settled = this.settledResult(row)
    if (settled) {
      return settled
    }
    // On this process's clock, as in `findDelivery`.
    if (row.leaseExpiresAt && row.leaseExpiresAt.getTime() > Date.now()) {
      return { status: 'IN_PROGRESS', deliveryId: row.id }
    }
    // Out of attempts, whether or not a document is filed: answered as
    // exhausted, as it would be with One up (`findExhausted`'s conditions), so
    // an outage changes nothing about it. Nothing filed: a reminder already
    // flagged undelivered is not emailed. Filed: the reminder task flags it
    // undelivered, as it would with One up. Only for an outage: a missing case
    // template keeps its own answer.
    if (
      skipped === 'UNAVAILABLE' &&
      !isUncertainStep(row.inFlightStep) &&
      row.attempts >= MAILBOX_DELIVERY_MAX_ATTEMPTS
    ) {
      return {
        status: row.status as MailboxDeliveryUnsettledStatus,
        deliveryId: row.id,
        attempts: row.attempts,
        skipped: 'ATTEMPTS_EXHAUSTED',
      }
    }
    if (!row.oneDocumentItemId && !row.inFlightStep) {
      return null
    }
    // The outage itself is logged once by `loginUnavailable`.
    if (skipped === 'UNCONFIGURED') {
      this.logger.warn(
        `Mailbox delivery ${row.id} already reached One but kind ${input.kind} has no case template or island.is classification; it waits for them`,
        {
          context: LOGGING_CONTEXT,
          deliveryId: row.id,
          kind: input.kind,
          status: row.status,
          inFlightStep: row.inFlightStep,
        },
      )
    }
    return {
      status: row.status as MailboxDeliveryUnsettledStatus,
      deliveryId: row.id,
      attempts: row.attempts,
      skipped,
    }
  }

  /**
   * Inserts the row unless the key already has one, then reads whichever row
   * holds the key. Not `findOrCreate`: it always runs inside a transaction
   * (the ambient CLS one, or one it opens), never as the autocommitted
   * statements this needs.
   */
  private async findOrInsert(
    input: DeliverToMailboxInput,
    company: DeliveryCompany,
  ): Promise<MailboxDeliveryModel> {
    await this.deliveryModel.bulkCreate(
      [
        {
          companyId: company.id,
          nationalId: company.nationalId,
          kind: input.kind,
          idempotencyKey: input.idempotencyKey,
          subject: input.subject,
        },
      ],
      { ignoreDuplicates: true, transaction: null },
    )

    const row = await this.deliveryModel.findOne({
      where: { idempotencyKey: input.idempotencyKey },
      transaction: null,
    })
    if (!row) {
      throw new InternalServerErrorException(
        'Mailbox delivery row missing right after insert',
      )
    }

    if (row.companyId !== company.id || row.kind !== input.kind) {
      throw new ConflictException(
        `Idempotency key already used by delivery ${row.id} for a different company or kind`,
      )
    }

    // The saved subject is what One gets, so a caller whose subject changed
    // for the same key is sending something other than it thinks. Only a
    // flag: the subject may name the company or the period.
    if (row.subject !== input.subject) {
      this.logger.warn(
        `Mailbox delivery ${row.id} was called again with a different subject; the saved one is used`,
        { context: LOGGING_CONTEXT, deliveryId: row.id, subjectMismatch: true },
      )
    }

    return row
  }

  /**
   * The result for a row that needs no work, or null if it needs some.
   *
   * UNCERTAIN wins, even over a saved `sent_at`: a late reply may have saved
   * the send's result into a row a person has already been told to check.
   * Otherwise a row is sent when its status is SENT or `sent_at` is set;
   * `island_is_document_id` says nothing, since One may confirm a send
   * without an id. `mailbox_delivery_sent_at_chk` already forbids `sent_at` on
   * any other status; the `sentAt` test is kept as defence in depth.
   */
  private settledResult(
    row: MailboxDeliveryModel,
  ): DeliverToMailboxResult | null {
    if (row.status === MailboxDeliveryStatusEnum.UNCERTAIN) {
      return { status: 'UNCERTAIN', deliveryId: row.id }
    }
    if (row.status === MailboxDeliveryStatusEnum.SENT || row.sentAt) {
      return {
        status: 'SENT',
        deliveryId: row.id,
        islandIsDocumentId: row.islandIsDocumentId ?? null,
        sentAt: row.sentAt,
        alreadySent: true,
      }
    }
    return null
  }

  /**
   * Claims the row with one conditional UPDATE ... RETURNING: it succeeds only
   * when the row is unsettled, no live lease is on it and it has attempts left
   * ({@link MAILBOX_DELIVERY_MAX_ATTEMPTS}). No `FOR UPDATE`, which would hold
   * a connection open across the calls to One.
   *
   * A row with a CreateDocument marker is claimed even with no attempts left:
   * its last claim died mid-call, and claiming it is what turns it UNCERTAIN
   * (no call to One follows); refusing it would leave it looking merely
   * exhausted. A send marker gets no such pass: the resumed send is an
   * attempt like any other, so a process that keeps dying mid-send runs out
   * of attempts and is reported exhausted.
   */
  private async claim(
    id: string,
    leaseToken: string,
  ): Promise<MailboxDeliveryModel | null> {
    const [count, rows] = await this.deliveryModel.update(
      {
        leaseToken,
        leaseExpiresAt: LEASE_EXPIRY,
        attempts: literal('attempts + 1'),
        lastAttemptAt: NOW,
      },
      {
        where: {
          id,
          status: { [Op.notIn]: SETTLED_STATUSES },
          [Op.and]: [
            { [Op.or]: LEASE_FREE },
            {
              [Op.or]: [
                { attempts: { [Op.lt]: MAILBOX_DELIVERY_MAX_ATTEMPTS } },
                { inFlightStep: { [Op.in]: UNCERTAIN_STEPS } },
              ],
            },
          ],
        },
        returning: true,
        transaction: null,
      },
    )
    return count > 0 && rows[0] ? rows[0] : null
  }

  /**
   * The row, if the claim was refused only because it has no attempts left:
   * unsettled, no live lease, no CreateDocument marker, and `attempts` at the
   * cap. A row whose last attempt still holds its lease is left to report
   * IN_PROGRESS.
   */
  private async findExhausted(
    id: string,
  ): Promise<MailboxDeliveryModel | null> {
    return this.deliveryModel.findOne({
      where: { [Op.and]: [{ id }, STUCK_WHERE.ATTEMPTS_EXHAUSTED] },
      attributes: ['id', 'status', 'attempts'],
      transaction: null,
    })
  }

  /**
   * A marker of an `UNCERTAIN` step (`ON_INTERRUPTED`) left by a process
   * that died mid-call: whether One acted is unknown.
   *
   * Matches the marker as well as the lease. If that call was merely slow and
   * its late save cleared the marker between the claim and this write, nothing
   * is uncertain: the lease is handed back and the row's current result is
   * returned (IN_PROGRESS if it still has work left, which the next call
   * resumes from the saved ids).
   */
  private async markInterrupted(
    row: MailboxDeliveryModel,
    step: MailboxDeliveryStepEnum,
    leaseToken: string,
  ): Promise<DeliverToMailboxResult> {
    const [count] = await this.deliveryModel.update(
      {
        status: MailboxDeliveryStatusEnum.UNCERTAIN,
        inFlightStep: null,
        lastError: `Interrupted during ${step}: whether One acted is unknown`,
        lastErrorNumber: null,
        leaseToken: null,
        leaseExpiresAt: null,
      },
      {
        where: { id: row.id, leaseToken, inFlightStep: step },
        transaction: null,
      },
    )

    if (count > 0) {
      this.logger.error(
        `Mailbox delivery ${row.id} was interrupted during ${step}; marked UNCERTAIN`,
        { context: LOGGING_CONTEXT, deliveryId: row.id, step },
      )
      return { status: 'UNCERTAIN', deliveryId: row.id }
    }

    this.logger.warn(
      `Mailbox delivery ${row.id}'s ${step} marker cleared before it could be marked UNCERTAIN`,
      { context: LOGGING_CONTEXT, deliveryId: row.id, step },
    )
    return this.releaseAndAnswerCurrent(row.id, leaseToken)
  }

  /**
   * A marker of a `RESUME` step (`ON_INTERRUPTED`, today only the send) left
   * by a process that died mid-call. The call is safe to repeat (a repeated
   * send is answered as already in the mailbox), so the marker is cleared and
   * the caller makes the call again from the saved ids: null.
   *
   * Matches the marker as `markInterrupted` does: if that call was merely slow
   * and its late save cleared the marker first, the row's current result is
   * returned instead and no call is made.
   */
  private async resumeInterrupted(
    row: MailboxDeliveryModel,
    step: MailboxDeliveryStepEnum,
    leaseToken: string,
  ): Promise<DeliverToMailboxResult | null> {
    const [count] = await this.deliveryModel.update(
      { inFlightStep: null },
      {
        where: { id: row.id, leaseToken, inFlightStep: step },
        transaction: null,
      },
    )

    if (count > 0) {
      this.logger.warn(
        `Mailbox delivery ${row.id} was interrupted during ${step}; making the call again`,
        { context: LOGGING_CONTEXT, deliveryId: row.id, step },
      )
      return null
    }

    this.logger.warn(
      `Mailbox delivery ${row.id}'s ${step} marker cleared before the call could be resumed`,
      { context: LOGGING_CONTEXT, deliveryId: row.id, step },
    )
    return this.releaseAndAnswerCurrent(row.id, leaseToken)
  }

  /**
   * Hands the lease back and answers the row as it now stands (IN_PROGRESS if
   * it still has work left, which the next call resumes from the saved ids).
   * For when a slow earlier call's late save got in first: it cleared the
   * marker this call meant to act on, settled the row before this call's
   * marker, or saved the send this call repeated.
   */
  private async releaseAndAnswerCurrent(
    id: string,
    leaseToken: string,
  ): Promise<DeliverToMailboxResult> {
    await this.release(id, leaseToken)
    const current = await this.deliveryModel.findOne({
      where: { id },
      transaction: null,
    })
    return (
      (current && this.settledResult(current)) ?? {
        status: 'IN_PROGRESS',
        deliveryId: id,
      }
    )
  }

  private async run(
    row: MailboxDeliveryModel,
    leaseToken: string,
    input: DeliverToMailboxInput,
    company: DeliveryCompany,
    config: MailboxDeliveryKindConfig,
  ): Promise<DeliverToMailboxResult> {
    // Set only while a marked call's outcome is not yet recorded.
    let inFlight: MailboxDeliveryStepEnum | null = null

    try {
      let caseItemId = row.oneCaseItemId
      if (!caseItemId) {
        // A case an earlier delivery left open would be found again by
        // CreateCase and this message filed into it.
        if (config.closeCaseAfterSend) {
          await this.closeLeftOpenCases(row)
        }
        const created = await this.oneSystems.createCase({
          nationalId: row.nationalId,
          customerName: company.name,
          caseType: config.caseType,
          portal: config.portal,
        })
        this.logReturnedId(row.id, 'CreateCase', {
          caseItemId: created.caseItemId,
          caseNumber: created.caseNumber,
        })
        caseItemId = await this.saveCase(row.id, created)
      }

      let documentItemId = row.oneDocumentItemId
      if (!documentItemId) {
        const pdf = await input.pdf()
        if (pdf.length === 0) {
          throw new InternalServerErrorException('The rendered PDF is empty')
        }

        const marked = await this.setMarker(
          row.id,
          leaseToken,
          MailboxDeliveryStepEnum.CREATE_DOCUMENT,
          {
            pdfSha256: createHash('sha256').update(pdf).digest('hex'),
            pdfSizeBytes: pdf.length,
          },
        )
        if (marked === 'SETTLED') {
          return this.releaseAndAnswerCurrent(row.id, leaseToken)
        }
        // After the marker write: until it lands, One has not been called.
        inFlight = MailboxDeliveryStepEnum.CREATE_DOCUMENT

        const document = await this.oneSystems.createDocument({
          caseItemId,
          subject: row.subject,
          file: pdf,
          extension: 'pdf',
          createDate: input.createDate,
          author: config.author,
          docCategory: config.docCategory,
          docType: config.docType,
          portal: config.portal,
        })
        this.logReturnedId(row.id, 'CreateDocument', {
          documentItemId: document.documentItemId,
        })
        const saved = await this.saveResult(
          row.id,
          MailboxDeliveryStepEnum.CREATE_DOCUMENT,
          { oneDocumentItemId: document.documentItemId },
          MailboxDeliveryStatusEnum.DOCUMENT_CREATED,
        )
        inFlight = null
        if (saved === 'KEPT_UNCERTAIN') {
          return { status: 'UNCERTAIN', deliveryId: row.id }
        }
        documentItemId = document.documentItemId
      }

      let islandIsDocumentId = row.islandIsDocumentId
      let sentAt = row.sentAt
      if (!sentAt) {
        const marked = await this.setMarker(
          row.id,
          leaseToken,
          MailboxDeliveryStepEnum.SEND_DOC_TO_ISLAND_IS,
        )
        if (marked === 'SETTLED') {
          // A slow earlier send's late save settled the row after this claim.
          return this.releaseAndAnswerCurrent(row.id, leaseToken)
        }
        inFlight = MailboxDeliveryStepEnum.SEND_DOC_TO_ISLAND_IS

        const sent = await this.oneSystems.sendDocToIslandIs({
          documentItemId,
          nationalId: row.nationalId,
          category: config.islandIsCategory,
          type: config.islandIsType,
        })
        sentAt = new Date()
        islandIsDocumentId = sent.islandIsDocumentId
        this.logReturnedId(row.id, 'SendDocToIslandIs', {
          islandIsDocumentId,
        })
        if (sent.alreadyInMailbox) {
          // island.is refused the send as a repeat: the document is already
          // in the mailbox, so the row is SENT like any other send.
          this.logger.warn(
            `Mailbox delivery ${row.id}: island.is already had the document, recording it as sent`,
            { context: LOGGING_CONTEXT, deliveryId: row.id, kind: row.kind },
          )
        }
        const saved = await this.saveResult(
          row.id,
          MailboxDeliveryStepEnum.SEND_DOC_TO_ISLAND_IS,
          { islandIsDocumentId, sentAt },
          MailboxDeliveryStatusEnum.SENT,
        )
        inFlight = null
        if (saved === 'KEPT_UNCERTAIN') {
          return { status: 'UNCERTAIN', deliveryId: row.id }
        }
        if (saved === 'ALREADY_SENT') {
          return this.releaseAndAnswerCurrent(row.id, leaseToken)
        }
      }

      if (config.closeCaseAfterSend) {
        await this.closeCase(row.id, row.kind, caseItemId)
      }

      await this.release(row.id, leaseToken)

      this.logger.info(`Mailbox delivery ${row.id} sent`, {
        context: LOGGING_CONTEXT,
        deliveryId: row.id,
        companyId: row.companyId,
        kind: row.kind,
      })

      return {
        status: 'SENT',
        deliveryId: row.id,
        islandIsDocumentId,
        sentAt,
        alreadySent: false,
      }
    } catch (error) {
      // The token lapsed and its renewal failed, or the config went missing,
      // between `checkLogin` and here. Login comes before the action, so One
      // was not reached: the claim's attempt is handed back.
      if (isUnavailableError(error)) {
        await this.releaseUnattempted(row.id, leaseToken, error)
        // By the same rule as the pre-check: a row that already holds a filed
        // document answers `skipped: 'UNAVAILABLE'`, never top-level, or the
        // reminder task would email it and orphan the document in One.
        return this.unavailableResult(input, this.loginUnavailable(error))
      }

      // Only an `UNCERTAIN` step (`ON_INTERRUPTED`: CreateDocument, whose
      // repeat would file a second copy) whose outcome is unclear is
      // UNCERTAIN. A failed send is repeated with the same document, which
      // island.is answers as already sent if it got there. Anything before a
      // marker (a render, CreateCase) left One untouched.
      const outcome =
        isUncertainStep(inFlight) && !isDefinitiveFor(inFlight, error)
          ? MailboxDeliveryStatusEnum.UNCERTAIN
          : MailboxDeliveryStatusEnum.FAILED
      await this.recordFailure(row.id, leaseToken, outcome, inFlight, error)
      throw error
    }
  }

  /**
   * Null when One has a token for us, otherwise UNAVAILABLE. Anything other
   * than a `OneSystemsError` is a bug and is thrown.
   */
  private async checkLogin(): Promise<DeliverToMailboxResult | null> {
    if (this.loginFailure && Date.now() < this.loginFailure.retryAfter) {
      return { status: 'UNAVAILABLE', reason: this.loginFailure.reason }
    }

    try {
      await this.oneSystems.checkLogin()
    } catch (error) {
      if (!isUnavailableError(error)) {
        throw error
      }
      return this.loginUnavailable(error)
    }

    if (this.loginFailure) {
      this.loginFailure = null
      this.logger.info('OneSystems Login works again', {
        context: LOGGING_CONTEXT,
      })
    }
    return null
  }

  async checkConnection(): Promise<{
    ok: boolean
    reason: string | null
    checkedAt: Date
  }> {
    // A failed check is answered again for a while without a request:
    // repeated clicks with a wrong password are the lockout risk the Login
    // backoff exists to prevent.
    if (
      this.lastFailedCheck &&
      Date.now() - this.lastFailedCheck.at < CHECK_RETRY_AFTER_MS
    ) {
      return {
        ok: false,
        reason: this.lastFailedCheck.reason,
        // When the Login that failed ran, not now.
        checkedAt: new Date(this.lastFailedCheck.at),
      }
    }

    try {
      await this.oneSystems.checkLogin({ fresh: true })
    } catch (error) {
      if (!isUnavailableError(error)) {
        throw error
      }
      // Kept in step with the deliveries: the backoff and the outage log.
      const result = this.loginUnavailable(error)
      const reason = result.status === 'UNAVAILABLE' ? result.reason : null
      const at = Date.now()
      this.lastFailedCheck = { at, reason }
      return { ok: false, reason, checkedAt: new Date(at) }
    }
    if (this.loginFailure) {
      this.loginFailure = null
      this.logger.info('OneSystems Login works again', {
        context: LOGGING_CONTEXT,
      })
    }
    return { ok: true, reason: null, checkedAt: new Date() }
  }

  /**
   * Records a Login failure and answers UNAVAILABLE. Logged at error when an
   * outage starts and again when its reason changes (One back up, but the
   * password rotated), not on every check.
   */
  private loginUnavailable(error: unknown): DeliverToMailboxResult {
    const reason = describeUnavailable(error)
    const previous = this.loginFailure
    this.loginFailure = {
      reason,
      retryAfter: Date.now() + LOGIN_RETRY_AFTER_MS,
    }
    if (previous?.reason !== reason) {
      this.logger.error(
        `OneSystems is unavailable (${reason}); mailbox deliveries wait without spending attempts until Login succeeds`,
        {
          context: LOGGING_CONTEXT,
          operation: isOneSystemsError(error) ? error.operation : undefined,
          reason: isOneSystemsError(error) ? error.reason : undefined,
          upstreamStatus: isOneSystemsError(error)
            ? error.upstreamStatus
            : undefined,
        },
      )
    }
    return { status: 'UNAVAILABLE', reason }
  }

  /**
   * Gives a claim back after One could not be reached: the attempt is
   * returned, the marker cleared (Login comes before the action, so the call
   * was never sent) and the lease released. The status is left as it was.
   */
  private async releaseUnattempted(
    id: string,
    leaseToken: string,
    error: unknown,
  ): Promise<void> {
    try {
      await this.deliveryModel.update(
        {
          attempts: literal('GREATEST(attempts - 1, 0)'),
          inFlightStep: null,
          lastError: describeError(error),
          lastErrorNumber: null,
          leaseToken: null,
          leaseExpiresAt: null,
        },
        { where: { id, leaseToken }, transaction: null },
      )
    } catch (writeError) {
      this.logger.error(
        `Could not hand back the attempt of mailbox delivery ${id}`,
        {
          context: LOGGING_CONTEXT,
          deliveryId: id,
          message:
            writeError instanceof Error
              ? writeError.message
              : String(writeError),
        },
      )
    }
  }

  /**
   * Logs what One returned before anything tries to save it, so an id is on
   * record even if the save fails or the process dies. These are One's and
   * island.is's own ids, not personal data.
   */
  private logReturnedId(
    deliveryId: string,
    operation: OneSystemsOperation,
    ids: Record<string, string | null>,
  ): void {
    this.logger.info(`Mailbox delivery ${deliveryId}: ${operation} returned`, {
      context: LOGGING_CONTEXT,
      deliveryId,
      operation,
      ...ids,
    })
  }

  /**
   * Closes `caseItemId` in One and records it on every sent delivery of
   * `kind` filed in it. Best effort, the record included: the letter is
   * already in the mailbox, so neither a failed close nor a failed write ever
   * fails the delivery. Either is logged, and the case is then left open or
   * unrecorded; `closeLeftOpenCases` tries again before the company's next
   * delivery of the kind (CloseCase is safe to repeat). Until then that
   * delivery would share the case.
   */
  private async closeCase(
    deliveryId: string,
    kind: MailboxDeliveryKindEnum,
    caseItemId: string,
  ): Promise<void> {
    try {
      await this.oneSystems.closeCase({ caseId: caseItemId })
      await this.deliveryModel.update(
        { oneCaseClosedAt: NOW },
        {
          where: {
            kind,
            oneCaseItemId: caseItemId,
            oneCaseClosedAt: null,
            sentAt: { [Op.ne]: null },
          },
          transaction: null,
        },
      )
    } catch (error) {
      this.logger.error(
        `Mailbox delivery ${deliveryId} was sent, but its case in One could not be closed, or the close not recorded`,
        {
          context: LOGGING_CONTEXT,
          deliveryId,
          kind,
          caseItemId,
          errorMessage: error instanceof Error ? error.message : String(error),
        },
      )
    }
  }

  /**
   * Closes the cases earlier sent deliveries of the same kind to the same
   * company left open, because their close failed or the process died
   * between the send and the close.
   */
  private async closeLeftOpenCases(row: MailboxDeliveryModel): Promise<void> {
    const open = await this.deliveryModel.findAll({
      where: {
        companyId: row.companyId,
        kind: row.kind,
        id: { [Op.ne]: row.id },
        sentAt: { [Op.ne]: null },
        oneCaseItemId: { [Op.ne]: null },
        oneCaseClosedAt: null,
      },
      attributes: ['id', 'oneCaseItemId'],
      transaction: null,
    })

    const closed = new Set<string>()
    for (const delivery of open) {
      const caseItemId = delivery.oneCaseItemId as string
      if (closed.has(caseItemId)) {
        continue
      }
      closed.add(caseItemId)
      await this.closeCase(delivery.id, row.kind, caseItemId)
    }
  }

  /**
   * Saves the case. If another worker saved one first, its case is kept and
   * used. CreateCase finds-or-creates, so both name the same case; ours is
   * logged all the same.
   */
  private async saveCase(
    id: string,
    created: OneSystemsCreateCaseResult,
  ): Promise<string> {
    const [count] = await this.deliveryModel.update(
      {
        oneCaseItemId: created.caseItemId,
        oneCaseNumber: created.caseNumber,
        status: MailboxDeliveryStatusEnum.CASE_CREATED,
      },
      { where: { id, oneCaseItemId: null }, transaction: null },
    )
    if (count > 0) {
      return created.caseItemId
    }

    const current = await this.deliveryModel.findOne({
      where: { id },
      attributes: ['id', 'oneCaseItemId'],
      transaction: null,
    })
    if (!current?.oneCaseItemId) {
      throw new InternalServerErrorException(
        `Could not save the One case for mailbox delivery ${id}`,
      )
    }
    if (current.oneCaseItemId !== created.caseItemId) {
      this.logger.warn(
        `Mailbox delivery ${id} already had case ${current.oneCaseItemId}; One returned ${created.caseItemId}, which is not used`,
        {
          context: LOGGING_CONTEXT,
          deliveryId: id,
          savedCaseItemId: current.oneCaseItemId,
          discardedCaseItemId: created.caseItemId,
        },
      )
    }
    return current.oneCaseItemId
  }

  /**
   * Writes a step's result, only while the step is unsaved (`SAVED_WHEN_SET`
   * IS NULL), and clears the marker. Not lease-gated, so a result One returned
   * is kept even after the lease lapsed.
   *
   * Never moves a row out of UNCERTAIN: another worker found this call's marker
   * after the lease lapsed and told its caller a person must check One. The
   * result is still saved there as that person's evidence, and
   * `KEPT_UNCERTAIN` is returned.
   *
   * A CreateDocument already saved means another worker's call got there
   * first; ours is then a duplicate in One, which is logged with its id and
   * thrown. A send already saved is no duplicate: island.is answers a repeat
   * of the same document as already in the mailbox, so it answers
   * `ALREADY_SENT`.
   */
  private async saveResult(
    id: string,
    step: MailboxDeliveryStepEnum,
    result: StepResult,
    status: MailboxDeliveryStatusEnum,
  ): Promise<'SAVED' | 'KEPT_UNCERTAIN' | 'ALREADY_SENT'> {
    const unsaved = { id, [SAVED_WHEN_SET[step]]: null }

    const [count] = await this.deliveryModel.update(
      { ...result, status, inFlightStep: null },
      {
        where: {
          ...unsaved,
          status: { [Op.ne]: MailboxDeliveryStatusEnum.UNCERTAIN },
        } as WhereOptions<MailboxDeliveryModel>,
        transaction: null,
      },
    )
    if (count > 0) {
      return 'SAVED'
    }

    // Nothing moves a row out of UNCERTAIN, so no race between the two writes.
    const [kept] = await this.deliveryModel.update(
      { ...result, inFlightStep: null },
      {
        where: {
          ...unsaved,
          status: MailboxDeliveryStatusEnum.UNCERTAIN,
        } as WhereOptions<MailboxDeliveryModel>,
        transaction: null,
      },
    )
    if (kept > 0) {
      this.logger.warn(
        `Mailbox delivery ${id} is UNCERTAIN; saved ${STEP_OPERATION[step]}'s result and kept the status`,
        { context: LOGGING_CONTEXT, deliveryId: id, step, ...result },
      )
      return 'KEPT_UNCERTAIN'
    }

    if (step === MailboxDeliveryStepEnum.SEND_DOC_TO_ISLAND_IS) {
      this.logger.warn(
        `Mailbox delivery ${id} was already recorded as sent; this send was a repeat of the same document`,
        { context: LOGGING_CONTEXT, deliveryId: id, step },
      )
      return 'ALREADY_SENT'
    }

    this.logger.error(
      `Mailbox delivery ${id} already had ${STEP_OPERATION[step]}'s result; what One just returned is a duplicate in One`,
      { context: LOGGING_CONTEXT, deliveryId: id, step, duplicate: result },
    )
    throw new InternalServerErrorException(
      `Mailbox delivery ${id} already had ${STEP_OPERATION[step]}'s result; One returned a duplicate`,
    )
  }

  /**
   * Writes the marker for the call about to be made, and renews the lease so it
   * covers that call. Requires the lease still to be ours: if another worker
   * has taken the row, this one must not call One.
   *
   * Never on a settled row (a marker there breaks
   * `mailbox_delivery_in_flight_settled_chk`): a slow earlier call's late save
   * may have settled it after this claim. That answers `SETTLED`, and the
   * caller makes no call.
   */
  private async setMarker(
    id: string,
    leaseToken: string,
    step: MailboxDeliveryStepEnum,
    extra: { pdfSha256?: string; pdfSizeBytes?: number } = {},
  ): Promise<'MARKED' | 'SETTLED'> {
    const [count] = await this.deliveryModel.update(
      { inFlightStep: step, leaseExpiresAt: LEASE_EXPIRY, ...extra },
      {
        where: { id, leaseToken, status: { [Op.notIn]: SETTLED_STATUSES } },
        transaction: null,
      },
    )
    if (count > 0) {
      return 'MARKED'
    }

    const current = await this.deliveryModel.findOne({
      where: { id, leaseToken },
      attributes: ['id', 'status'],
      transaction: null,
    })
    if (current && SETTLED_STATUSES.includes(current.status)) {
      this.logger.warn(
        `Mailbox delivery ${id} settled before ${step}; not calling One`,
        { context: LOGGING_CONTEXT, deliveryId: id, step },
      )
      return 'SETTLED'
    }
    throw new InternalServerErrorException(
      `Lost the lease on mailbox delivery ${id} before ${step}`,
    )
  }

  private async release(id: string, leaseToken: string): Promise<void> {
    try {
      await this.deliveryModel.update(
        { leaseToken: null, leaseExpiresAt: null },
        { where: { id, leaseToken }, transaction: null },
      )
    } catch (error) {
      // The work is recorded; the lease simply expires.
      this.logger.warn(
        `Could not release the lease on mailbox delivery ${id}`,
        {
          context: LOGGING_CONTEXT,
          deliveryId: id,
          message: error instanceof Error ? error.message : String(error),
        },
      )
    }
  }

  /**
   * Records FAILED or UNCERTAIN, clears the marker and releases the lease in one
   * write. If this write itself fails, the marker (if any) stays in the row, so
   * the next claim still finds it: UNCERTAIN for CreateDocument, a resent send
   * otherwise.
   *
   * Skipped when the step's result is already saved (`SAVED_WHEN_SET`): the
   * save committed but its reply was lost, or another worker's save won. The
   * row then already says what happened, and a SENT row must never become
   * UNCERTAIN. The lease is still released.
   */
  private async recordFailure(
    id: string,
    leaseToken: string,
    outcome: MailboxDeliveryStatusEnum,
    step: MailboxDeliveryStepEnum | null,
    error: unknown,
  ): Promise<void> {
    this.logger.error(
      `Mailbox delivery ${id} ${outcome}${step ? ` during ${step}` : ''}`,
      {
        context: LOGGING_CONTEXT,
        deliveryId: id,
        outcome,
        step,
        operation: isOneSystemsError(error) ? error.operation : undefined,
        reason: isOneSystemsError(error) ? error.reason : undefined,
        upstreamStatus: isOneSystemsError(error)
          ? error.upstreamStatus
          : undefined,
        errorNumber: isOneSystemsError(error)
          ? toLoggableErrorNumber(error.errorNumber)
          : undefined,
      },
    )

    try {
      const [count] = await this.deliveryModel.update(
        {
          status: outcome,
          inFlightStep: null,
          lastError: describeError(error),
          // The loggable form, never the raw value: an ErrorNumber that could
          // be a kennitala is stored withheld, like it is logged.
          lastErrorNumber: isOneSystemsError(error)
            ? (toLoggableErrorNumber(error.errorNumber) ?? null)
            : null,
          leaseToken: null,
          leaseExpiresAt: null,
        },
        {
          // Never over a settled row: a late save may have settled it, and
          // a SENT row must stay SENT.
          where: {
            id,
            leaseToken,
            status: { [Op.notIn]: SETTLED_STATUSES },
            ...(step ? { [SAVED_WHEN_SET[step]]: null } : {}),
          },
          transaction: null,
        },
      )
      if (count === 0) {
        this.logger.warn(
          `Mailbox delivery ${id}'s ${outcome} was not recorded: the lease was lost or ${step ?? 'the step'}'s result is already saved`,
          { context: LOGGING_CONTEXT, deliveryId: id, step },
        )
        await this.release(id, leaseToken)
      }
    } catch (writeError) {
      this.logger.error(
        `Could not record the failure of mailbox delivery ${id}`,
        {
          context: LOGGING_CONTEXT,
          deliveryId: id,
          message:
            writeError instanceof Error
              ? writeError.message
              : String(writeError),
        },
      )
    }
  }
}

/**
 * Where a delivery stands, from its own columns: the one rule `findDelivery`
 * and the admin page use, so they cannot classify a row differently. On this
 * process's clock, not Postgres's as the claim uses: close enough for a
 * caller deciding whether to wait or offer an action, and a lease is minutes
 * long. The writes that act on it (`rearmExhausted`, `settleUncertain`)
 * re-check on Postgres's clock.
 */
export function classifyDelivery(
  row: Pick<
    MailboxDeliveryModel,
    'status' | 'inFlightStep' | 'leaseExpiresAt' | 'attempts'
  >,
  now: number = Date.now(),
): { interrupted: boolean; inProgress: boolean; exhausted: boolean } {
  const leaseLive = Boolean(
    row.leaseExpiresAt && row.leaseExpiresAt.getTime() > now,
  )
  const unsettled = !SETTLED_STATUSES.includes(row.status)
  return {
    // Only an interrupted CreateDocument needs a person: an interrupted send
    // is resumed by the next claim.
    interrupted: unsettled && isUncertainStep(row.inFlightStep) && !leaseLive,
    inProgress: unsettled && leaseLive,
    exhausted:
      unsettled &&
      !isUncertainStep(row.inFlightStep) &&
      !leaseLive &&
      row.attempts >= MAILBOX_DELIVERY_MAX_ATTEMPTS,
  }
}

/**
 * Refuses a key that is not exactly the one
 * `buildMailboxDeliveryIdempotencyKey` gives for this kind, company and the
 * key's own discriminator. The key is the only guard against a second send,
 * and it is checked only by exact match, so a key in any other spelling
 * (another kind or company, a lower-case or padded discriminator, a
 * hand-built format) is a caller bug that would slip past that guard or trip
 * another delivery's. A part the builder refuses is the same bug.
 */
function assertCanonicalKey(
  input: Pick<DeliverToMailboxInput, 'idempotencyKey' | 'kind'>,
  companyId: string,
): void {
  const prefix = mailboxDeliveryIdempotencyKeyPrefix(input.kind, companyId)
  let canonical: string | null
  try {
    canonical = buildMailboxDeliveryIdempotencyKey({
      kind: input.kind,
      companyId,
      discriminator: input.idempotencyKey.slice(prefix.length),
    })
  } catch {
    canonical = null
  }
  if (input.idempotencyKey !== canonical) {
    throw new InternalServerErrorException(
      'A mailbox delivery idempotency key must be built with buildMailboxDeliveryIdempotencyKey for this kind and company',
    )
  }
}

/**
 * True when One certainly did not act on `step`'s call. Defers to the
 * client's operation-aware `isDefinitiveOneSystemsFailure`, and also requires
 * the error to come from that call (or the Login in front of it), so an error
 * labelled with some other operation is never taken as proof about this one.
 */
function isDefinitiveFor(
  step: MailboxDeliveryStepEnum,
  error: unknown,
): boolean {
  return (
    isOneSystemsError(error) &&
    (error.operation === 'Login' || error.operation === STEP_OPERATION[step]) &&
    isDefinitiveOneSystemsFailure(error)
  )
}

/**
 * The text kept in `last_error` (never logged), cut to `MAX_ERROR_LENGTH`.
 * `OneSystemsError` messages are written by the client and never carry a token
 * or password; One's `errorMessage` may echo input, which this row already
 * holds. It must never be shown in a log or a UI unfiltered.
 */
function describeError(error: unknown): string {
  let text: string
  if (isOneSystemsError(error)) {
    const status = error.upstreamStatus ? ` ${error.upstreamStatus}` : ''
    text = `${error.operation} ${error.reason}${status}: ${error.errorMessage ?? error.message}`
  } else {
    text = error instanceof Error ? error.message : String(error)
  }
  return text.slice(0, MAX_ERROR_LENGTH)
}

/**
 * One cannot be reached at all, as opposed to one call failing: Login failed
 * (whatever the reason), or the client is missing its configuration.
 */
function isUnavailableError(error: unknown): boolean {
  return (
    isOneSystemsError(error) &&
    (error.operation === 'Login' || error.reason === 'CONFIG')
  )
}

/** Safe to log: operation, reason and HTTP status, never One's text. */
function describeUnavailable(error: unknown): string {
  if (!isOneSystemsError(error)) {
    return 'unknown'
  }
  const status = error.upstreamStatus ? ` ${error.upstreamStatus}` : ''
  return `${error.operation} ${error.reason}${status}`
}
