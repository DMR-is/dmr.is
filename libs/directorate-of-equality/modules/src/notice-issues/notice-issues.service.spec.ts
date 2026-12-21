import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common'

import { buildMailboxDeliveryIdempotencyKey } from '../mailbox-delivery/mailbox-delivery.idempotency-key'
import { MAILBOX_DELIVERY_MAX_ATTEMPTS } from '../mailbox-delivery/mailbox-delivery.service'
import {
  MailboxDeliveryKindEnum,
  MailboxDeliveryStatusEnum,
  MailboxDeliveryStepEnum,
} from '../mailbox-delivery/models/mailbox-delivery.enums'
import {
  NOTICE_REASON,
  NoticeReasonEnum,
} from '../notice-dispatch/notice-dispatch.reasons'
import {
  NoticeOutboxKindEnum,
  NoticeOutboxStatusEnum,
} from '../notice-outbox/models/notice-outbox.enums'
import { ReportTypeEnum } from '../report/models/report.model'
import {
  NoticeIssueActionEnum,
  NoticeIssueChannelEnum,
  NoticeIssueKindEnum,
  NoticeIssueStatusEnum,
} from './dto/notice-issues.dto'
import { NoticeIssuesService } from './notice-issues.service'

const REPORT_ID = '9feed2d2-c9cb-46cc-8c25-3b11a161a6b7'
const COMPANY_ID = '5f0c0b9e-2d3a-4b6c-8e1f-0a1b2c3d4e5f'
const NOTICE_ID = '8a866f95-d105-463d-98e5-e1c366ebb034'
const DELIVERY_ID = '05bcda52-69e1-48af-be42-28ec483e2ce0'
const NATIONAL_ID = '1234567890'
const ACTOR = { id: 'user-1', name: 'Anna Jónsdóttir' }

const DENIED_KEY = buildMailboxDeliveryIdempotencyKey({
  kind: MailboxDeliveryKindEnum.EQUALITY_REPORT_DENIED,
  companyId: COMPANY_ID,
  discriminator: REPORT_ID,
})

const AUDIT =
  /^(Re-armed|Reconciled) by Anna Jónsdóttir \(user-1\) on \d{4}-\d{2}-\d{2}$/

const notice = (overrides: Record<string, unknown> = {}) => ({
  id: NOTICE_ID,
  kind: NoticeOutboxKindEnum.REPORT_DENIED,
  status: NoticeOutboxStatusEnum.FAILED,
  reportId: REPORT_ID,
  attempts: 5,
  lastError: 'send failed',
  createdAt: new Date('2026-11-11T14:00:00Z'),
  processedAt: new Date('2026-11-11T14:30:00Z'),
  ...overrides,
})

const delivery = (overrides: Record<string, unknown> = {}) => ({
  id: DELIVERY_ID,
  kind: MailboxDeliveryKindEnum.EQUALITY_REPORT_DENIED,
  companyId: COMPANY_ID,
  idempotencyKey: DENIED_KEY,
  status: MailboxDeliveryStatusEnum.FAILED,
  attempts: 1,
  inFlightStep: null,
  leaseExpiresAt: null,
  oneCaseNumber: null,
  oneDocumentItemId: null,
  lastError: 'CreateDocument REJECTED: may echo the recipient kennitala',
  lastErrorNumber: null,
  lastAttemptAt: new Date('2026-11-11T14:30:00Z'),
  sentAt: null,
  ...overrides,
})

describe('NoticeIssuesService', () => {
  const logger = { info: jest.fn(), warn: jest.fn(), error: jest.fn() }
  let notices: {
    findAll: jest.Mock
    findByPk: jest.Mock
    findOne: jest.Mock
    update: jest.Mock
    count: jest.Mock
  }
  let deliveries: { findAll: jest.Mock; findByPk: jest.Mock }
  let reports: { findAll: jest.Mock }
  let companyReports: { findAll: jest.Mock }
  let companies: { findAll: jest.Mock }
  let dispatch: { findOverdueNotices: jest.Mock }
  let mailbox: {
    findStuckDeliveries: jest.Mock
    countStuckDeliveries: jest.Mock
    rearmExhausted: jest.Mock
    settleUncertain: jest.Mock
    checkConnection: jest.Mock
    mailboxOpenTest: jest.Mock
    isMailboxOpenFor: jest.Mock
  }
  let companyEmail: { settleReconciledMailbox: jest.Mock }
  let service: NoticeIssuesService

  beforeEach(() => {
    jest.clearAllMocks()
    notices = {
      findAll: jest.fn().mockResolvedValue([]),
      findByPk: jest.fn().mockResolvedValue(notice()),
      findOne: jest.fn().mockResolvedValue(null),
      update: jest.fn().mockResolvedValue([1]),
      count: jest.fn().mockResolvedValue(0),
    }
    deliveries = {
      findAll: jest.fn().mockResolvedValue([]),
      findByPk: jest.fn().mockResolvedValue(null),
    }
    reports = {
      findAll: jest.fn().mockResolvedValue([
        {
          id: REPORT_ID,
          type: ReportTypeEnum.EQUALITY,
          identifier: 'KTPQZW',
        },
      ]),
    }
    companyReports = {
      findAll: jest
        .fn()
        .mockResolvedValue([{ reportId: REPORT_ID, companyId: COMPANY_ID }]),
    }
    companies = {
      findAll: jest
        .fn()
        .mockResolvedValue([
          { id: COMPANY_ID, name: 'Jafnréttisstofa', nationalId: NATIONAL_ID },
        ]),
    }
    dispatch = {
      findOverdueNotices: jest
        .fn()
        .mockResolvedValue({ total: 0, notices: [] }),
    }
    companyEmail = {
      settleReconciledMailbox: jest.fn().mockResolvedValue(undefined),
    }
    mailbox = {
      findStuckDeliveries: jest.fn().mockResolvedValue([]),
      countStuckDeliveries: jest.fn().mockResolvedValue({
        UNCERTAIN: 0,
        INTERRUPTED: 0,
        ATTEMPTS_EXHAUSTED: 0,
      }),
      rearmExhausted: jest.fn().mockResolvedValue(true),
      settleUncertain: jest.fn().mockResolvedValue(true),
      checkConnection: jest
        .fn()
        .mockResolvedValue({ ok: true, reason: null, checkedAt: new Date() }),
      mailboxOpenTest: jest
        .fn()
        .mockResolvedValue({ everyone: false, allows: () => false }),
      isMailboxOpenFor: jest.fn().mockResolvedValue(true),
    }
    service = new NoticeIssuesService(
      logger as never,
      notices as never,
      deliveries as never,
      reports as never,
      companyReports as never,
      companies as never,
      dispatch as never,
      mailbox as never,
      companyEmail as never,
    )
  })

  const REDRIVEN = {
    status: NoticeOutboxStatusEnum.PENDING,
    processedAt: null,
    channel: null,
    attempts: 0,
    lastAttemptAt: null,
    lastError: null,
  }

  describe('getIssues', () => {
    it('lists a failed notice with its report, company and delivery, without the delivery last_error', async () => {
      notices.findAll.mockResolvedValueOnce([notice()])
      notices.count.mockResolvedValueOnce(1)
      deliveries.findAll.mockResolvedValueOnce([
        delivery({ attempts: MAILBOX_DELIVERY_MAX_ATTEMPTS }),
      ])

      const issues = await service.getIssues()

      expect(issues.items).toHaveLength(1)
      expect(issues.total).toBe(1)
      expect(issues.items[0]).toMatchObject({
        id: NOTICE_ID,
        status: NoticeIssueStatusEnum.FAILED,
        action: NoticeIssueActionEnum.RETRY,
        kind: NoticeIssueKindEnum.REPORT_DENIED,
        reason: NoticeReasonEnum.SEND_FAILED,
        noticeId: NOTICE_ID,
        reportId: REPORT_ID,
        reportIdentifier: 'KTPQZW',
        reportType: ReportTypeEnum.EQUALITY,
        companyName: 'Jafnréttisstofa',
        mailboxOnly: false,
        date: new Date('2026-11-11T14:30:00Z'),
        delivery: {
          id: DELIVERY_ID,
          exhausted: true,
          needsReconciling: false,
          inProgress: false,
          uncertainStep: null,
        },
      })
      expect(JSON.stringify(issues)).not.toContain('kennitala')
      expect(deliveries.findAll).toHaveBeenCalledWith({
        where: { idempotencyKey: [DENIED_KEY] },
      })
    })

    it('offers a retry for a failed notice with no delivery (an email failure)', async () => {
      notices.findAll.mockResolvedValueOnce([notice()])

      const issues = await service.getIssues()

      expect(issues.items[0]).toMatchObject({
        status: NoticeIssueStatusEnum.FAILED,
        action: NoticeIssueActionEnum.RETRY,
        delivery: null,
      })
    })

    it('offers reconciling, not a retry, for an exhausted delivery holding a filed document', async () => {
      notices.findAll.mockResolvedValueOnce([notice()])
      notices.count.mockResolvedValueOnce(1)
      deliveries.findAll.mockResolvedValueOnce([
        delivery({
          status: MailboxDeliveryStatusEnum.DOCUMENT_CREATED,
          oneDocumentItemId: 'doc-1',
          attempts: MAILBOX_DELIVERY_MAX_ATTEMPTS,
          inFlightStep: MailboxDeliveryStepEnum.SEND_DOC_TO_ISLAND_IS,
        }),
      ])

      const issues = await service.getIssues()

      expect(issues.items[0]).toMatchObject({
        status: NoticeIssueStatusEnum.UNCERTAIN,
        action: NoticeIssueActionEnum.RECONCILE,
        delivery: {
          exhausted: true,
          needsReconciling: true,
          uncertainStep: MailboxDeliveryStepEnum.SEND_DOC_TO_ISLAND_IS,
        },
      })
    })

    it('offers nothing while a worker holds the lease', async () => {
      notices.findAll.mockResolvedValueOnce([notice()])
      deliveries.findAll.mockResolvedValueOnce([
        delivery({
          status: MailboxDeliveryStatusEnum.CASE_CREATED,
          inFlightStep: MailboxDeliveryStepEnum.CREATE_DOCUMENT,
          leaseExpiresAt: new Date(Date.now() + 60_000),
        }),
      ])

      const issues = await service.getIssues()

      expect(issues.items[0]).toMatchObject({
        status: NoticeIssueStatusEnum.IN_PROGRESS,
        action: null,
      })
    })

    it('lists failed notices oldest first, with no time window', async () => {
      await service.getIssues()

      expect(notices.findAll).toHaveBeenCalledWith({
        where: { status: NoticeOutboxStatusEnum.FAILED },
        order: [['processedAt', 'ASC']],
        limit: 100,
      })
    })

    it('shows an overdue notice as held, with no act, dated when it was queued', async () => {
      const held = notice({
        status: NoticeOutboxStatusEnum.PENDING,
        lastError: 'the filing company is quarantined',
        processedAt: null,
      })
      dispatch.findOverdueNotices.mockResolvedValueOnce({
        total: 1,
        notices: [{ noticeId: NOTICE_ID }],
      })
      notices.findAll
        .mockResolvedValueOnce([]) // failed
        .mockResolvedValueOnce([held]) // overdue

      const issues = await service.getIssues()

      expect(issues.items).toEqual([
        expect.objectContaining({
          status: NoticeIssueStatusEnum.HELD,
          action: null,
          reason: NoticeReasonEnum.QUARANTINED,
          date: new Date('2026-11-11T14:00:00Z'),
        }),
      ])
    })

    it('offers reconciling for an overdue notice its uncertain delivery holds back', async () => {
      dispatch.findOverdueNotices.mockResolvedValueOnce({
        total: 1,
        notices: [{ noticeId: NOTICE_ID }],
      })
      notices.findAll
        .mockResolvedValueOnce([])
        .mockResolvedValueOnce([
          notice({ status: NoticeOutboxStatusEnum.PENDING, processedAt: null }),
        ])
      deliveries.findAll.mockResolvedValueOnce([
        delivery({ status: MailboxDeliveryStatusEnum.UNCERTAIN }),
      ])

      const issues = await service.getIssues()

      expect(issues.items[0]).toMatchObject({
        status: NoticeIssueStatusEnum.UNCERTAIN,
        action: NoticeIssueActionEnum.RECONCILE,
      })
    })

    it('returns the total behind all three sources', async () => {
      notices.count.mockResolvedValueOnce(250)
      dispatch.findOverdueNotices.mockResolvedValueOnce({
        total: 120,
        notices: [],
      })
      mailbox.countStuckDeliveries.mockResolvedValueOnce({
        UNCERTAIN: 2,
        INTERRUPTED: 1,
        ATTEMPTS_EXHAUSTED: 4,
      })

      const issues = await service.getIssues()

      expect(issues.total).toBe(377)
      expect(mailbox.countStuckDeliveries).toHaveBeenCalledWith([
        MailboxDeliveryKindEnum.SALARY_REPORT_DEADLINE_REMINDER,
        MailboxDeliveryKindEnum.EQUALITY_REPORT_DEADLINE_REMINDER,
      ])
    })

    it.each([
      [
        'an interrupted CreateDocument',
        {
          inFlightStep: MailboxDeliveryStepEnum.CREATE_DOCUMENT,
          leaseExpiresAt: new Date(Date.now() - 60_000),
        },
        MailboxDeliveryStepEnum.CREATE_DOCUMENT,
      ],
      [
        'an UNCERTAIN row with no document',
        { status: MailboxDeliveryStatusEnum.UNCERTAIN },
        MailboxDeliveryStepEnum.CREATE_DOCUMENT,
      ],
      [
        'an UNCERTAIN row with a document',
        {
          status: MailboxDeliveryStatusEnum.UNCERTAIN,
          oneDocumentItemId: 'doc-1',
        },
        MailboxDeliveryStepEnum.SEND_DOC_TO_ISLAND_IS,
      ],
    ])(
      'flags %s as needing reconciling and names the step in doubt',
      async (_what, overrides, step) => {
        notices.findAll.mockResolvedValueOnce([notice()])
        deliveries.findAll.mockResolvedValueOnce([delivery(overrides)])

        const issues = await service.getIssues()

        expect(issues.items[0]).toMatchObject({
          status: NoticeIssueStatusEnum.UNCERTAIN,
          action: NoticeIssueActionEnum.RECONCILE,
          delivery: {
            needsReconciling: true,
            inProgress: false,
            exhausted: false,
            uncertainStep: step,
          },
        })
      },
    )

    it('lists only reminder deliveries among the stuck ones, with no report', async () => {
      mailbox.findStuckDeliveries.mockResolvedValueOnce([{ deliveryId: 'd-1' }])
      deliveries.findAll.mockResolvedValueOnce([
        delivery({
          id: 'd-1',
          kind: MailboxDeliveryKindEnum.EQUALITY_REPORT_DEADLINE_REMINDER,
          status: MailboxDeliveryStatusEnum.UNCERTAIN,
        }),
      ])

      const issues = await service.getIssues()

      expect(mailbox.findStuckDeliveries).toHaveBeenCalledWith(100, [
        MailboxDeliveryKindEnum.SALARY_REPORT_DEADLINE_REMINDER,
        MailboxDeliveryKindEnum.EQUALITY_REPORT_DEADLINE_REMINDER,
      ])
      expect(issues.items).toEqual([
        expect.objectContaining({
          id: 'd-1',
          status: NoticeIssueStatusEnum.UNCERTAIN,
          action: NoticeIssueActionEnum.RECONCILE,
          kind: NoticeIssueKindEnum.EQUALITY_REPORT_DEADLINE_REMINDER,
          reason: null,
          noticeId: null,
          reportId: null,
          reportType: null,
          companyName: 'Jafnréttisstofa',
          mailboxOnly: true,
        }),
      ])
    })

    it('shows a reminder out of attempts as stopped, with no act', async () => {
      mailbox.findStuckDeliveries.mockResolvedValueOnce([{ deliveryId: 'd-1' }])
      deliveries.findAll.mockResolvedValueOnce([
        delivery({
          id: 'd-1',
          kind: MailboxDeliveryKindEnum.SALARY_REPORT_DEADLINE_REMINDER,
          attempts: MAILBOX_DELIVERY_MAX_ATTEMPTS,
        }),
      ])

      const issues = await service.getIssues()

      expect(issues.items[0]).toMatchObject({
        status: NoticeIssueStatusEnum.STOPPED,
        action: null,
      })
    })

    it('puts rows needing a person first, oldest first within a status, undated last', async () => {
      const OTHER_REPORT = '11111111-2222-4333-8444-555555555555'
      const reminder = (id: string, overrides: Record<string, unknown>) =>
        delivery({
          id,
          kind: MailboxDeliveryKindEnum.SALARY_REPORT_DEADLINE_REMINDER,
          ...overrides,
        })
      dispatch.findOverdueNotices.mockResolvedValueOnce({
        total: 1,
        notices: [{ noticeId: 'held' }],
      })
      notices.findAll
        .mockResolvedValueOnce([
          notice({
            id: 'late',
            processedAt: new Date('2026-11-12T00:00:00Z'),
          }),
          notice({
            id: 'early',
            reportId: OTHER_REPORT,
            processedAt: new Date('2026-11-10T00:00:00Z'),
          }),
        ])
        .mockResolvedValueOnce([
          notice({
            id: 'held',
            status: NoticeOutboxStatusEnum.PENDING,
            createdAt: new Date('2026-01-01T00:00:00Z'),
            processedAt: null,
          }),
        ])
      mailbox.findStuckDeliveries.mockResolvedValueOnce([
        { deliveryId: 'in-progress' },
        { deliveryId: 'stopped-undated' },
        { deliveryId: 'stopped' },
        { deliveryId: 'uncertain' },
      ])
      // The reminders are read before the notices' deliveries.
      deliveries.findAll
        .mockResolvedValueOnce([
          reminder('in-progress', {
            status: MailboxDeliveryStatusEnum.PENDING,
            leaseExpiresAt: new Date(Date.now() + 60_000),
            lastAttemptAt: new Date('2025-01-01T00:00:00Z'),
          }),
          reminder('stopped-undated', {
            attempts: MAILBOX_DELIVERY_MAX_ATTEMPTS,
            lastAttemptAt: null,
          }),
          reminder('stopped', {
            attempts: MAILBOX_DELIVERY_MAX_ATTEMPTS,
            lastAttemptAt: new Date('2026-12-02T00:00:00Z'),
          }),
          reminder('uncertain', {
            status: MailboxDeliveryStatusEnum.UNCERTAIN,
            lastAttemptAt: new Date('2026-12-01T00:00:00Z'),
          }),
        ])
        .mockResolvedValueOnce([])

      const issues = await service.getIssues()

      expect(issues.items.map((i) => [i.id, i.status])).toEqual([
        ['uncertain', NoticeIssueStatusEnum.UNCERTAIN],
        ['early', NoticeIssueStatusEnum.FAILED],
        ['late', NoticeIssueStatusEnum.FAILED],
        ['stopped', NoticeIssueStatusEnum.STOPPED],
        ['stopped-undated', NoticeIssueStatusEnum.STOPPED],
        ['in-progress', NoticeIssueStatusEnum.IN_PROGRESS],
        ['held', NoticeIssueStatusEnum.HELD],
      ])
    })

    it('offers reconciling, not a retry that gives up again, for a notice no longer owed whose document is in One', async () => {
      notices.findAll.mockResolvedValueOnce([
        notice({
          lastError: NOTICE_REASON.staleButMayHaveReachedOne(
            NOTICE_REASON.notOwed('APPROVED', 'REPORT_DENIED'),
            DELIVERY_ID,
          ),
        }),
      ])
      deliveries.findAll.mockResolvedValueOnce([
        delivery({
          status: MailboxDeliveryStatusEnum.DOCUMENT_CREATED,
          oneDocumentItemId: 'doc-1',
          attempts: 2,
        }),
      ])

      const issues = await service.getIssues()

      expect(issues.items[0]).toMatchObject({
        status: NoticeIssueStatusEnum.UNCERTAIN,
        action: NoticeIssueActionEnum.RECONCILE,
        reason: NoticeReasonEnum.NOT_OWED_IN_ONE,
        channel: NoticeIssueChannelEnum.MAILBOX,
        mailboxOnly: true,
      })
    })

    describe('channel', () => {
      const R = NOTICE_REASON
      const STALE = R.notOwed('APPROVED', 'REPORT_DENIED')
      const OPEN = { everyone: null, allows: () => true }
      const CLOSED = { everyone: false, allows: () => false }

      // A failed approval or denial, by its reason, the mailbox now, and how
      // far its delivery got. Each row pins one branch: dropping it changes
      // the answer.
      it.each<
        [
          string,
          string | null,
          boolean,
          Record<string, unknown> | null,
          NoticeIssueChannelEnum,
        ]
      >([
        [
          'send failed, nothing in One',
          R.sendFailed,
          true,
          null,
          NoticeIssueChannelEnum.EMAIL,
        ],
        [
          'send failed, closed',
          R.sendFailed,
          false,
          null,
          NoticeIssueChannelEnum.EMAIL,
        ],
        [
          'send failed, document filed',
          R.sendFailed,
          false,
          { oneDocumentItemId: 'doc-1' },
          NoticeIssueChannelEnum.MAILBOX,
        ],
        [
          'send failed, sent',
          R.sendFailed,
          false,
          {
            status: MailboxDeliveryStatusEnum.SENT,
            oneDocumentItemId: 'doc-1',
            sentAt: new Date(),
          },
          NoticeIssueChannelEnum.MAILBOX,
        ],
        [
          'send failed, call interrupted',
          R.sendFailed,
          false,
          { inFlightStep: MailboxDeliveryStepEnum.CREATE_DOCUMENT },
          NoticeIssueChannelEnum.MAILBOX,
        ],
        [
          'send failed, mid-call',
          R.sendFailed,
          false,
          {
            status: MailboxDeliveryStatusEnum.PENDING,
            leaseExpiresAt: new Date(Date.now() + 60_000),
          },
          NoticeIssueChannelEnum.MAILBOX,
        ],
        [
          'no recipient, open',
          R.noRecipient,
          true,
          null,
          NoticeIssueChannelEnum.EMAIL,
        ],
        [
          'attempts used',
          R.deliveryAttemptsUsed(DELIVERY_ID),
          false,
          null,
          NoticeIssueChannelEnum.MAILBOX,
        ],
        [
          'mailbox off',
          R.mailboxOff,
          false,
          null,
          NoticeIssueChannelEnum.MAILBOX,
        ],
        [
          'filed, waiting',
          R.deliveryFiledWaiting(DELIVERY_ID),
          false,
          null,
          NoticeIssueChannelEnum.MAILBOX,
        ],
        [
          'waits for Login',
          R.deliveryWaitsForLogin(DELIVERY_ID),
          false,
          null,
          NoticeIssueChannelEnum.MAILBOX,
        ],
        [
          'One unavailable',
          R.oneUnavailable('Login HTTP 503'),
          false,
          null,
          NoticeIssueChannelEnum.MAILBOX,
        ],
        [
          'kind unconfigured',
          R.kindUnconfigured('EQUALITY_REPORT_DENIED'),
          false,
          null,
          NoticeIssueChannelEnum.MAILBOX,
        ],
        [
          'in progress',
          R.deliveryInProgress(DELIVERY_ID),
          false,
          null,
          NoticeIssueChannelEnum.MAILBOX,
        ],
        [
          'not owed, in One',
          R.staleButMayHaveReachedOne(STALE, DELIVERY_ID),
          false,
          null,
          NoticeIssueChannelEnum.MAILBOX,
        ],
        ['not owed, open', STALE, true, null, NoticeIssueChannelEnum.MAILBOX],
        ['not owed, closed', STALE, false, null, NoticeIssueChannelEnum.EMAIL],
        ['no reason, open', null, true, null, NoticeIssueChannelEnum.MAILBOX],
        ['no reason, closed', null, false, null, NoticeIssueChannelEnum.EMAIL],
      ])('%s', async (_case, lastError, open, deliveryOverrides, channel) => {
        mailbox.mailboxOpenTest.mockResolvedValueOnce(open ? OPEN : CLOSED)
        notices.findAll.mockResolvedValueOnce([notice({ lastError })])
        deliveries.findAll.mockResolvedValueOnce(
          deliveryOverrides ? [delivery(deliveryOverrides)] : [],
        )

        const issues = await service.getIssues()

        expect(issues.items[0].channel).toBe(channel)
      })

      it('is email for a notice whose email failed', async () => {
        notices.findAll.mockResolvedValueOnce([notice()])

        const issues = await service.getIssues()

        expect(issues.items[0].channel).toBe(NoticeIssueChannelEnum.EMAIL)
      })

      it('is email for a notice with no address, even with a delivery started', async () => {
        notices.findAll.mockResolvedValueOnce([
          notice({ lastError: NOTICE_REASON.noRecipient }),
        ])
        deliveries.findAll.mockResolvedValueOnce([
          delivery({ status: MailboxDeliveryStatusEnum.CASE_CREATED }),
        ])

        const issues = await service.getIssues()

        expect(issues.items[0].channel).toBe(NoticeIssueChannelEnum.EMAIL)
      })

      it('is the mailbox for a failed receipt with nothing in One', async () => {
        notices.findAll.mockResolvedValueOnce([
          notice({ kind: NoticeOutboxKindEnum.REPORT_SUBMITTED }),
        ])
        deliveries.findAll.mockResolvedValueOnce([
          delivery({ status: MailboxDeliveryStatusEnum.FAILED }),
        ])

        const issues = await service.getIssues()

        expect(issues.items[0].channel).toBe(NoticeIssueChannelEnum.MAILBOX)
      })

      it('is the mailbox for a delivery that used its attempts before One had a case', async () => {
        notices.findAll.mockResolvedValueOnce([
          notice({
            lastError: NOTICE_REASON.deliveryAttemptsUsed(DELIVERY_ID),
          }),
        ])
        deliveries.findAll.mockResolvedValueOnce([
          delivery({
            status: MailboxDeliveryStatusEnum.PENDING,
            attempts: MAILBOX_DELIVERY_MAX_ATTEMPTS,
          }),
        ])

        const issues = await service.getIssues()

        expect(issues.items[0].channel).toBe(NoticeIssueChannelEnum.MAILBOX)
      })

      it('is email for a failed send whose delivery is FAILED with nothing in One', async () => {
        notices.findAll.mockResolvedValueOnce([notice()])
        deliveries.findAll.mockResolvedValueOnce([
          delivery({ status: MailboxDeliveryStatusEnum.FAILED }),
        ])

        const issues = await service.getIssues()

        expect(issues.items[0].channel).toBe(NoticeIssueChannelEnum.EMAIL)
      })

      it('is the mailbox for a failed send that had a document in One', async () => {
        notices.findAll.mockResolvedValueOnce([notice()])
        deliveries.findAll.mockResolvedValueOnce([
          delivery({
            status: MailboxDeliveryStatusEnum.FAILED,
            oneDocumentItemId: 'doc-1',
          }),
        ])

        const issues = await service.getIssues()

        expect(issues.items[0].channel).toBe(NoticeIssueChannelEnum.MAILBOX)
      })

      it('is the mailbox for a delivery that may have reached One', async () => {
        notices.findAll.mockResolvedValueOnce([
          notice({ lastError: NOTICE_REASON.deliveryUncertain(DELIVERY_ID) }),
        ])
        deliveries.findAll.mockResolvedValueOnce([
          delivery({ status: MailboxDeliveryStatusEnum.UNCERTAIN }),
        ])

        const issues = await service.getIssues()

        expect(issues.items[0].channel).toBe(NoticeIssueChannelEnum.MAILBOX)
      })

      it('is the mailbox for a held receipt, which never goes by email', async () => {
        dispatch.findOverdueNotices.mockResolvedValueOnce({
          total: 1,
          notices: [{ noticeId: NOTICE_ID }],
        })
        notices.findAll.mockResolvedValueOnce([]).mockResolvedValueOnce([
          notice({
            kind: NoticeOutboxKindEnum.REPORT_SUBMITTED,
            status: NoticeOutboxStatusEnum.PENDING,
            lastError: NOTICE_REASON.mailboxOff,
            processedAt: null,
          }),
        ])

        const issues = await service.getIssues()

        expect(issues.items[0]).toMatchObject({
          channel: NoticeIssueChannelEnum.MAILBOX,
          mailboxOnly: true,
        })
      })

      it('is the mailbox for a reminder', async () => {
        mailbox.findStuckDeliveries.mockResolvedValueOnce([
          { deliveryId: 'd-1' },
        ])
        deliveries.findAll.mockResolvedValueOnce([
          delivery({
            id: 'd-1',
            kind: MailboxDeliveryKindEnum.SALARY_REPORT_DEADLINE_REMINDER,
            attempts: MAILBOX_DELIVERY_MAX_ATTEMPTS,
          }),
        ])

        const issues = await service.getIssues()

        expect(issues.items[0].channel).toBe(NoticeIssueChannelEnum.MAILBOX)
      })
    })

    it('reads an unknown reason as OTHER, not as English text', async () => {
      notices.findAll.mockResolvedValueOnce([
        notice({ lastError: 'fixed by hand in SQL' }),
      ])

      const issues = await service.getIssues()

      expect(issues.items[0].reason).toBe(NoticeReasonEnum.OTHER)
      expect(JSON.stringify(issues)).not.toContain('fixed by hand')
    })

    describe('mailboxOpen', () => {
      const original = process.env.ONESYSTEMS_ENABLED
      afterEach(() => {
        // Assigning undefined would store the string "undefined".
        if (original === undefined) delete process.env.ONESYSTEMS_ENABLED
        else process.env.ONESYSTEMS_ENABLED = original
      })

      it("tests each row's company with the send path's rule, read once", async () => {
        const allows = jest.fn((id) => id === NATIONAL_ID)
        mailbox.mailboxOpenTest.mockResolvedValueOnce({
          everyone: null,
          allows,
        })
        notices.findAll.mockResolvedValueOnce([notice()])

        const issues = await service.getIssues()

        expect(issues.items[0].mailboxOpen).toBe(true)
        expect(allows).toHaveBeenCalledWith(NATIONAL_ID)
        expect(mailbox.mailboxOpenTest).toHaveBeenCalledTimes(1)
        expect(JSON.stringify(issues)).not.toContain(NATIONAL_ID)
      })

      it('is closed when the rule says so', async () => {
        notices.findAll.mockResolvedValueOnce([notice()])

        const issues = await service.getIssues()

        expect(issues.items[0].mailboxOpen).toBe(false)
      })

      it('follows the flag for a notice with no filing company, as the dispatcher does', async () => {
        companyReports.findAll.mockResolvedValueOnce([])
        notices.findAll.mockResolvedValue([notice()])

        process.env.ONESYSTEMS_ENABLED = 'true'
        expect((await service.getIssues()).items[0].mailboxOpen).toBe(true)

        process.env.ONESYSTEMS_ENABLED = 'false'
        companyReports.findAll.mockResolvedValueOnce([])
        expect((await service.getIssues()).items[0].mailboxOpen).toBe(false)
      })
    })
  })

  describe('getRecentDeliveries', () => {
    it('lists the latest sent letters with their company, newest first', async () => {
      deliveries.findAll.mockResolvedValueOnce([
        delivery({
          status: MailboxDeliveryStatusEnum.SENT,
          sentAt: new Date('2026-11-12T11:00:00Z'),
          oneDocumentItemId: 'doc-1',
        }),
      ])

      const recent = await service.getRecentDeliveries()

      expect(deliveries.findAll).toHaveBeenCalledWith({
        where: { status: MailboxDeliveryStatusEnum.SENT },
        order: [['sentAt', 'DESC']],
        limit: 20,
      })
      expect(recent).toEqual([
        expect.objectContaining({
          companyName: 'Jafnréttisstofa',
          delivery: expect.objectContaining({ id: DELIVERY_ID }),
        }),
      ])
      expect(JSON.stringify(recent)).not.toContain('kennitala')
    })
  })

  describe('checkOneSystems', () => {
    it('passes the result through with the time of the real Login', async () => {
      const checkedAt = new Date('2026-11-12T10:00:00Z')
      mailbox.checkConnection.mockResolvedValueOnce({
        ok: false,
        reason: 'Login HTTP 401',
        checkedAt,
      })

      await expect(service.checkOneSystems(ACTOR)).resolves.toEqual({
        ok: false,
        reason: 'Login HTTP 401',
        checkedAt,
      })
    })
  })

  describe('retryNotice', () => {
    it('refuses a notice that does not exist', async () => {
      notices.findByPk.mockResolvedValueOnce(null)

      await expect(service.retryNotice(NOTICE_ID, ACTOR)).rejects.toThrow(
        NotFoundException,
      )
    })

    it('tells the admin why in Icelandic', async () => {
      deliveries.findAll.mockResolvedValueOnce([
        delivery({ status: MailboxDeliveryStatusEnum.UNCERTAIN }),
      ])

      await expect(service.retryNotice(NOTICE_ID, ACTOR)).rejects.toMatchObject(
        {
          response: {
            translatedMessage: expect.stringContaining('Staðfestu stöðuna'),
          },
        },
      )
    })

    it('refuses a notice that is not FAILED', async () => {
      notices.findByPk.mockResolvedValueOnce(
        notice({ status: NoticeOutboxStatusEnum.PENDING }),
      )

      await expect(service.retryNotice(NOTICE_ID, ACTOR)).rejects.toThrow(
        ConflictException,
      )
      expect(notices.update).not.toHaveBeenCalled()
    })

    it('re-drives a notice that has no delivery (an email failure)', async () => {
      await service.retryNotice(NOTICE_ID, ACTOR)

      expect(mailbox.rearmExhausted).not.toHaveBeenCalled()
      expect(notices.update).toHaveBeenCalledWith(REDRIVEN, {
        where: { id: NOTICE_ID, status: NoticeOutboxStatusEnum.FAILED },
        transaction: null,
      })
    })

    it('re-arms an exhausted delivery through the mailbox module, then re-drives the notice', async () => {
      deliveries.findAll.mockResolvedValueOnce([
        delivery({ attempts: MAILBOX_DELIVERY_MAX_ATTEMPTS }),
      ])

      await service.retryNotice(NOTICE_ID, ACTOR)

      expect(mailbox.rearmExhausted).toHaveBeenCalledWith(
        DELIVERY_ID,
        MailboxDeliveryStatusEnum.FAILED,
        expect.stringMatching(AUDIT),
      )
      expect(notices.update.mock.calls[0][0]).toEqual(REDRIVEN)
    })

    it('refuses when the re-arm finds the delivery moved', async () => {
      deliveries.findAll.mockResolvedValueOnce([
        delivery({ attempts: MAILBOX_DELIVERY_MAX_ATTEMPTS }),
      ])
      mailbox.rearmExhausted.mockResolvedValueOnce(false)

      await expect(service.retryNotice(NOTICE_ID, ACTOR)).rejects.toThrow(
        ConflictException,
      )
      expect(notices.update).not.toHaveBeenCalled()
    })

    it('leaves a delivery with attempts left as it is', async () => {
      deliveries.findAll.mockResolvedValueOnce([delivery({ attempts: 2 })])

      await service.retryNotice(NOTICE_ID, ACTOR)

      expect(mailbox.rearmExhausted).not.toHaveBeenCalled()
      expect(notices.update.mock.calls[0][0]).toEqual(REDRIVEN)
    })

    it.each([
      ['UNCERTAIN', { status: MailboxDeliveryStatusEnum.UNCERTAIN }],
      [
        'interrupted',
        {
          inFlightStep: MailboxDeliveryStepEnum.CREATE_DOCUMENT,
          leaseExpiresAt: null,
        },
      ],
      ['in progress', { leaseExpiresAt: new Date(Date.now() + 60_000) }],
      [
        'out of attempts with a filed document',
        {
          status: MailboxDeliveryStatusEnum.DOCUMENT_CREATED,
          oneDocumentItemId: 'doc-1',
          attempts: MAILBOX_DELIVERY_MAX_ATTEMPTS,
        },
      ],
      [
        'holding a filed document with attempts left',
        {
          status: MailboxDeliveryStatusEnum.DOCUMENT_CREATED,
          oneDocumentItemId: 'doc-1',
          attempts: 2,
        },
      ],
    ])('refuses while the delivery is %s', async (_state, overrides) => {
      deliveries.findAll.mockResolvedValueOnce([delivery(overrides)])

      await expect(service.retryNotice(NOTICE_ID, ACTOR)).rejects.toThrow(
        ConflictException,
      )
      expect(mailbox.rearmExhausted).not.toHaveBeenCalled()
      expect(notices.update).not.toHaveBeenCalled()
    })

    it('refuses a receipt while its mailbox is closed, as the page does', async () => {
      notices.findByPk.mockResolvedValueOnce(
        notice({ kind: NoticeOutboxKindEnum.REPORT_SUBMITTED }),
      )
      mailbox.isMailboxOpenFor.mockResolvedValueOnce(false)

      await expect(service.retryNotice(NOTICE_ID, ACTOR)).rejects.toThrow(
        ConflictException,
      )
      expect(mailbox.isMailboxOpenFor).toHaveBeenCalledWith(COMPANY_ID)
      expect(notices.update).not.toHaveBeenCalled()
    })

    it('retries a receipt once its mailbox is open', async () => {
      notices.findByPk.mockResolvedValueOnce(
        notice({ kind: NoticeOutboxKindEnum.REPORT_SUBMITTED }),
      )

      await service.retryNotice(NOTICE_ID, ACTOR)

      expect(notices.update.mock.calls[0][0]).toEqual(REDRIVEN)
    })

    it('does not ask about the mailbox for an approval with nothing in One', async () => {
      await service.retryNotice(NOTICE_ID, ACTOR)

      expect(mailbox.isMailboxOpenFor).not.toHaveBeenCalled()
      expect(notices.update.mock.calls[0][0]).toEqual(REDRIVEN)
    })

    it('refuses when the notice changed meanwhile', async () => {
      notices.update.mockResolvedValueOnce([0])

      await expect(service.retryNotice(NOTICE_ID, ACTOR)).rejects.toThrow(
        ConflictException,
      )
    })
  })

  describe('reconcileDelivery', () => {
    const uncertain = (overrides: Record<string, unknown> = {}) =>
      delivery({ status: MailboxDeliveryStatusEnum.UNCERTAIN, ...overrides })

    const READ = {
      status: MailboxDeliveryStatusEnum.UNCERTAIN,
      inFlightStep: null,
      oneDocumentItemId: null,
      sentAt: null,
    }

    it('refuses a delivery that does not exist', async () => {
      await expect(
        service.reconcileDelivery(DELIVERY_ID, { outcome: 'SENT' }, ACTOR),
      ).rejects.toThrow(NotFoundException)
    })

    // A company message has no notice and no task that reads the delivery
    // again: without this, its recipient stays unconfirmed on the timeline.
    it.each(
      (['SENT', 'NOT_SENT'] as const).flatMap((outcome) =>
        [
          MailboxDeliveryKindEnum.COMPANY_MESSAGE,
          MailboxDeliveryKindEnum.COMPANY_MESSAGE_SALARY,
          MailboxDeliveryKindEnum.COMPANY_MESSAGE_EQUALITY,
        ].map((kind) => [outcome, kind] as const),
      ),
    )(
      'settles a company message recipient as %s (%s), under the person who checked One',
      async (outcome, kind) => {
        const batchId = '7f1c2a3b-0000-4000-8000-000000000001'
        deliveries.findByPk.mockResolvedValueOnce(
          uncertain({
            kind,
            idempotencyKey: buildMailboxDeliveryIdempotencyKey({
              kind,
              companyId: COMPANY_ID,
              discriminator: batchId,
            }),
          }),
        )

        await service.reconcileDelivery(
          DELIVERY_ID,
          { outcome, documentItemId: 'doc-9' },
          ACTOR,
        )

        expect(companyEmail.settleReconciledMailbox).toHaveBeenCalledWith(
          batchId,
          COMPANY_ID,
          outcome,
          ACTOR.id,
        )
        expect(notices.findOne).not.toHaveBeenCalled()
      },
    )

    // The delivery is settled by then and the route would refuse a retry, so
    // a failure on the recipient is logged rather than returned as an error.
    it('still answers when settling the company message recipient fails', async () => {
      deliveries.findByPk.mockResolvedValueOnce(
        uncertain({
          kind: MailboxDeliveryKindEnum.COMPANY_MESSAGE,
          idempotencyKey: buildMailboxDeliveryIdempotencyKey({
            kind: MailboxDeliveryKindEnum.COMPANY_MESSAGE,
            companyId: COMPANY_ID,
            discriminator: '7f1c2a3b-0000-4000-8000-000000000001',
          }),
        }),
      )
      companyEmail.settleReconciledMailbox.mockRejectedValueOnce(
        new Error('connection reset'),
      )

      await expect(
        service.reconcileDelivery(
          DELIVERY_ID,
          { outcome: 'SENT', documentItemId: 'doc-9' },
          ACTOR,
        ),
      ).resolves.not.toThrow()
      expect(logger.error).toHaveBeenCalled()
    })

    it('leaves company messages alone when reconciling a notice', async () => {
      deliveries.findByPk.mockResolvedValueOnce(uncertain())

      await service.reconcileDelivery(
        DELIVERY_ID,
        { outcome: 'SENT', documentItemId: 'doc-9' },
        ACTOR,
      )

      expect(companyEmail.settleReconciledMailbox).not.toHaveBeenCalled()
    })

    it('refuses a delivery that needs no reconciling', async () => {
      deliveries.findByPk.mockResolvedValueOnce(delivery())

      await expect(
        service.reconcileDelivery(DELIVERY_ID, { outcome: 'SENT' }, ACTOR),
      ).rejects.toThrow(ConflictException)
      expect(mailbox.settleUncertain).not.toHaveBeenCalled()
    })

    it('refuses SENT without a document id', async () => {
      deliveries.findByPk.mockResolvedValueOnce(uncertain())

      await expect(
        service.reconcileDelivery(DELIVERY_ID, { outcome: 'SENT' }, ACTOR),
      ).rejects.toThrow(BadRequestException)
      expect(mailbox.settleUncertain).not.toHaveBeenCalled()
    })

    it('settles SENT through the mailbox module with what it read, then re-drives its FAILED notice', async () => {
      deliveries.findByPk.mockResolvedValueOnce(uncertain())
      notices.findOne.mockResolvedValueOnce(notice())

      await service.reconcileDelivery(
        DELIVERY_ID,
        { outcome: 'SENT', documentItemId: 'doc-9' },
        ACTOR,
      )

      expect(mailbox.settleUncertain).toHaveBeenCalledWith(
        DELIVERY_ID,
        READ,
        'SENT',
        'doc-9',
        expect.stringMatching(AUDIT),
      )
      expect(notices.findOne).toHaveBeenCalledWith({
        where: {
          reportId: REPORT_ID,
          kind: NoticeOutboxKindEnum.REPORT_DENIED,
          status: NoticeOutboxStatusEnum.FAILED,
        },
      })
      expect(notices.update.mock.calls[0][0]).toEqual(REDRIVEN)
    })

    it('keeps a saved document id over the one given', async () => {
      deliveries.findByPk.mockResolvedValueOnce(
        uncertain({ oneDocumentItemId: 'doc-saved' }),
      )

      await service.reconcileDelivery(
        DELIVERY_ID,
        { outcome: 'SENT', documentItemId: 'doc-other' },
        ACTOR,
      )

      expect(mailbox.settleUncertain.mock.calls[0][3]).toBe('doc-saved')
    })

    it('settles an interrupted delivery with its marker as read', async () => {
      deliveries.findByPk.mockResolvedValueOnce(
        delivery({
          status: MailboxDeliveryStatusEnum.CASE_CREATED,
          inFlightStep: MailboxDeliveryStepEnum.CREATE_DOCUMENT,
        }),
      )

      await service.reconcileDelivery(
        DELIVERY_ID,
        { outcome: 'NOT_SENT' },
        ACTOR,
      )

      expect(mailbox.settleUncertain).toHaveBeenCalledWith(
        DELIVERY_ID,
        {
          status: MailboxDeliveryStatusEnum.CASE_CREATED,
          inFlightStep: MailboxDeliveryStepEnum.CREATE_DOCUMENT,
          oneDocumentItemId: null,
          sentAt: null,
        },
        'NOT_SENT',
        null,
        expect.stringMatching(AUDIT),
      )
    })

    it.each(['SENT', 'NOT_SENT'] as const)(
      'settles an exhausted delivery holding a filed document as %s, then re-drives its notice',
      async (outcome) => {
        deliveries.findByPk.mockResolvedValueOnce(
          delivery({
            status: MailboxDeliveryStatusEnum.DOCUMENT_CREATED,
            oneDocumentItemId: 'doc-1',
            attempts: MAILBOX_DELIVERY_MAX_ATTEMPTS,
            inFlightStep: MailboxDeliveryStepEnum.SEND_DOC_TO_ISLAND_IS,
          }),
        )
        notices.findOne.mockResolvedValueOnce(notice())

        await service.reconcileDelivery(DELIVERY_ID, { outcome }, ACTOR)

        expect(mailbox.settleUncertain).toHaveBeenCalledWith(
          DELIVERY_ID,
          {
            status: MailboxDeliveryStatusEnum.DOCUMENT_CREATED,
            inFlightStep: MailboxDeliveryStepEnum.SEND_DOC_TO_ISLAND_IS,
            oneDocumentItemId: 'doc-1',
            sentAt: null,
          },
          outcome,
          'doc-1',
          expect.stringMatching(AUDIT),
        )
        expect(notices.update.mock.calls[0][0]).toEqual(REDRIVEN)
      },
    )

    it('settles a filed, unsent document with attempts left, which its notice may have given up on', async () => {
      deliveries.findByPk.mockResolvedValueOnce(
        delivery({
          status: MailboxDeliveryStatusEnum.DOCUMENT_CREATED,
          oneDocumentItemId: 'doc-1',
          attempts: 2,
        }),
      )

      await service.reconcileDelivery(DELIVERY_ID, { outcome: 'SENT' }, ACTOR)

      expect(mailbox.settleUncertain).toHaveBeenCalledWith(
        DELIVERY_ID,
        expect.objectContaining({ oneDocumentItemId: 'doc-1' }),
        'SENT',
        'doc-1',
        expect.stringMatching(AUDIT),
      )
    })

    it('still refuses an exhausted delivery with nothing filed: that one is retried', async () => {
      deliveries.findByPk.mockResolvedValueOnce(
        delivery({ attempts: MAILBOX_DELIVERY_MAX_ATTEMPTS }),
      )

      await expect(
        service.reconcileDelivery(DELIVERY_ID, { outcome: 'SENT' }, ACTOR),
      ).rejects.toThrow(ConflictException)
      expect(mailbox.settleUncertain).not.toHaveBeenCalled()
    })

    it('refuses NOT_SENT once One confirmed the send', async () => {
      deliveries.findByPk.mockResolvedValueOnce(
        uncertain({ sentAt: new Date(), oneDocumentItemId: 'doc-1' }),
      )

      await expect(
        service.reconcileDelivery(DELIVERY_ID, { outcome: 'NOT_SENT' }, ACTOR),
      ).rejects.toThrow(ConflictException)
      expect(mailbox.settleUncertain).not.toHaveBeenCalled()
    })

    it('refuses while a worker holds the lease', async () => {
      deliveries.findByPk.mockResolvedValueOnce(
        delivery({
          inFlightStep: MailboxDeliveryStepEnum.SEND_DOC_TO_ISLAND_IS,
          leaseExpiresAt: new Date(Date.now() + 60_000),
        }),
      )

      await expect(
        service.reconcileDelivery(DELIVERY_ID, { outcome: 'NOT_SENT' }, ACTOR),
      ).rejects.toThrow(ConflictException)
    })

    it('refuses when the delivery changed meanwhile', async () => {
      deliveries.findByPk.mockResolvedValueOnce(uncertain())
      mailbox.settleUncertain.mockResolvedValueOnce(false)

      await expect(
        service.reconcileDelivery(DELIVERY_ID, { outcome: 'NOT_SENT' }, ACTOR),
      ).rejects.toThrow(ConflictException)
      expect(notices.update).not.toHaveBeenCalled()
    })

    it('touches no notice for a reminder delivery', async () => {
      deliveries.findByPk.mockResolvedValueOnce(
        uncertain({
          kind: MailboxDeliveryKindEnum.SALARY_REPORT_DEADLINE_REMINDER,
        }),
      )

      await service.reconcileDelivery(
        DELIVERY_ID,
        { outcome: 'NOT_SENT' },
        ACTOR,
      )

      expect(notices.findOne).not.toHaveBeenCalled()
      expect(notices.update).not.toHaveBeenCalled()
    })

    it('leaves a notice that is not FAILED to the dispatcher', async () => {
      deliveries.findByPk.mockResolvedValueOnce(uncertain())

      await service.reconcileDelivery(
        DELIVERY_ID,
        { outcome: 'NOT_SENT' },
        ACTOR,
      )

      expect(notices.findOne).toHaveBeenCalled()
      expect(notices.update).not.toHaveBeenCalled()
    })
  })
})
