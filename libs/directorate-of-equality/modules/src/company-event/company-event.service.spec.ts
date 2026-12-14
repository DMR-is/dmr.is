import { getModelToken } from '@nestjs/sequelize'
import { Test } from '@nestjs/testing'

import { LOGGER_PROVIDER } from '@dmr.is/logging'

import {
  CompanySectorEnum,
  CompanyStatusEnum,
} from '../company/models/company.enums'
import { CompanyModel } from '../company/models/company.model'
import {
  CompanyEventModel,
  CompanyEventTypeEnum,
  CompanyReminderTierEnum,
} from '../company/models/company-event.model'
import { CompanyReportModel } from '../company/models/company-report.model'
import {
  NoticeOutboxChannelEnum,
  NoticeOutboxKindEnum,
} from '../notice-outbox/models/notice-outbox.enums'
import { ReportTypeEnum } from '../report/models/report.enums'
import { ReportModel } from '../report/models/report.model'
import { UserModel } from '../user/models/user.model'
import { CompanyEventService } from './company-event.service'

const mockLogger = {
  debug: jest.fn(),
  info: jest.fn(),
  warn: jest.fn(),
  error: jest.fn(),
}

describe('CompanyEventService', () => {
  let service: CompanyEventService
  let create: jest.Mock
  let findAll: jest.Mock
  let findOne: jest.Mock
  let findFiling: jest.Mock
  let findCompany: jest.Mock
  let findReports: jest.Mock

  beforeEach(async () => {
    jest.clearAllMocks()
    create = jest.fn().mockResolvedValue({})
    findAll = jest.fn().mockResolvedValue([])
    findOne = jest.fn().mockResolvedValue(null)
    findFiling = jest.fn().mockResolvedValue({ companyId: 'company-1' })
    findCompany = jest
      .fn()
      .mockResolvedValue({ id: 'company-1', status: CompanyStatusEnum.ACTIVE })
    findReports = jest.fn().mockResolvedValue([])

    const module = await Test.createTestingModule({
      providers: [
        CompanyEventService,
        { provide: LOGGER_PROVIDER, useValue: mockLogger },
        {
          provide: getModelToken(CompanyEventModel),
          useValue: { create, findAll, findOne },
        },
        {
          provide: getModelToken(CompanyReportModel),
          useValue: { findOne: findFiling },
        },
        {
          provide: getModelToken(CompanyModel),
          useValue: { findByPk: findCompany },
        },
        {
          provide: getModelToken(ReportModel),
          useValue: { findAll: findReports },
        },
      ],
    }).compile()

    service = module.get(CompanyEventService)
  })

  it('emitCreated inserts a CREATED row with the initial status and no transition', async () => {
    await service.emitCreated('company-1', CompanyStatusEnum.ACTIVE)

    expect(create).toHaveBeenCalledWith({
      companyId: 'company-1',
      eventType: CompanyEventTypeEnum.CREATED,
      actorUserId: null,
      status: CompanyStatusEnum.ACTIVE,
    })
  })

  it('emitStatusChanged snapshots the new status and records from/to + reason', async () => {
    await service.emitStatusChanged(
      'company-1',
      CompanyStatusEnum.ACTIVE,
      CompanyStatusEnum.INACTIVE,
      'admin-1',
      'merger',
    )

    expect(create).toHaveBeenCalledWith({
      companyId: 'company-1',
      eventType: CompanyEventTypeEnum.STATUS_CHANGED,
      actorUserId: 'admin-1',
      status: CompanyStatusEnum.INACTIVE,
      fromStatus: CompanyStatusEnum.ACTIVE,
      toStatus: CompanyStatusEnum.INACTIVE,
      reason: 'merger',
    })
  })

  it('emitDueDateChanged records the actor, the old and new date and the reason', async () => {
    const from = new Date('2026-10-10T23:59:59.999Z')
    const to = new Date('2026-11-20T23:59:59.999Z')

    await service.emitDueDateChanged(
      'company-1',
      CompanyStatusEnum.ACTIVE,
      CompanyEventTypeEnum.EQUALITY_REPORT_DUE_DATE_CHANGED,
      from,
      to,
      'admin-1',
      'extension granted',
    )

    expect(create).toHaveBeenCalledWith({
      companyId: 'company-1',
      eventType: CompanyEventTypeEnum.EQUALITY_REPORT_DUE_DATE_CHANGED,
      actorUserId: 'admin-1',
      status: CompanyStatusEnum.ACTIVE,
      fromDueAt: from,
      toDueAt: to,
      reason: 'extension granted',
    })
  })

  it('emitSectorChanged records the actor and the old and new sector', async () => {
    await service.emitSectorChanged(
      'company-1',
      CompanyStatusEnum.ACTIVE,
      CompanySectorEnum.UNKNOWN,
      CompanySectorEnum.RADUNEYTI,
      'admin-1',
    )

    expect(create).toHaveBeenCalledWith({
      companyId: 'company-1',
      eventType: CompanyEventTypeEnum.SECTOR_CHANGED,
      actorUserId: 'admin-1',
      status: CompanyStatusEnum.ACTIVE,
      fromSector: CompanySectorEnum.UNKNOWN,
      toSector: CompanySectorEnum.RADUNEYTI,
    })
  })

  it('getByCompanyId returns mapped DTOs ordered oldest first', async () => {
    findAll.mockResolvedValue([
      { fromModel: (reportType: unknown) => ({ id: 'e1', reportType }) },
      { fromModel: (reportType: unknown) => ({ id: 'e2', reportType }) },
    ])

    const result = await service.getByCompanyId('company-1')

    expect(findAll).toHaveBeenCalledWith({
      where: { companyId: 'company-1' },
      include: [{ model: UserModel, as: 'actor', required: false }],
      order: [['createdAt', 'ASC']],
    })
    expect(result).toEqual([
      { id: 'e1', reportType: null },
      { id: 'e2', reportType: null },
    ])
  })

  it('hasDeadlineReminderEvent keys the lookup on tier and due date', async () => {
    findOne.mockResolvedValue({ id: 'e1' })

    const result = await service.hasDeadlineReminderEvent(
      'company-1',
      CompanyEventTypeEnum.EQUALITY_REPORT_DEADLINE_REMINDER_SENT,
      CompanyReminderTierEnum.TWO_WEEKS,
      '2026-12-01T00:00:00.000Z',
    )

    expect(findOne).toHaveBeenCalledWith({
      where: {
        companyId: 'company-1',
        eventType: CompanyEventTypeEnum.EQUALITY_REPORT_DEADLINE_REMINDER_SENT,
        reminderTier: CompanyReminderTierEnum.TWO_WEEKS,
        reason: '2026-12-01T00:00:00.000Z',
      },
      attributes: ['id'],
    })
    expect(result).toBe(true)
  })

  it('emitDeadlineReminderEvent stores the tier and due date', async () => {
    await service.emitDeadlineReminderEvent(
      'company-1',
      CompanyStatusEnum.ACTIVE,
      CompanyEventTypeEnum.SALARY_REPORT_DEADLINE_REMINDER_NO_EMAIL,
      CompanyReminderTierEnum.DUE,
      '2026-12-01T00:00:00.000Z',
    )

    expect(create).toHaveBeenCalledWith(
      {
        companyId: 'company-1',
        eventType:
          CompanyEventTypeEnum.SALARY_REPORT_DEADLINE_REMINDER_NO_EMAIL,
        status: CompanyStatusEnum.ACTIVE,
        reason: '2026-12-01T00:00:00.000Z',
        reminderTier: CompanyReminderTierEnum.DUE,
      },
      expect.anything(),
    )
  })

  /*
   * The reminder task runs on its advisory lock's transaction for the whole
   * run. On it, the event (the record that a reminder went out) would roll
   * back with any later failure while the send stands, and its foreign key
   * would hold a lock on the company until the run ends.
   */
  it('emitDeadlineReminderEvent writes outside the caller’s transaction', async () => {
    await service.emitDeadlineReminderEvent(
      'company-1',
      CompanyStatusEnum.ACTIVE,
      CompanyEventTypeEnum.EQUALITY_REPORT_DEADLINE_REMINDER_SENT,
      CompanyReminderTierEnum.TWO_WEEKS,
      '2026-12-01T00:00:00.000Z',
    )

    expect(create).toHaveBeenCalledTimes(1)
    expect(create.mock.calls[0][1]).toEqual({ transaction: null })
  })

  describe('emitReportSend', () => {
    it('records a sent notice on the filing company, outside any transaction', async () => {
      await service.emitReportSend({
        reportId: 'report-1',
        eventType: CompanyEventTypeEnum.REPORT_NOTICE_SENT,
        noticeKind: NoticeOutboxKindEnum.REPORT_DENIED,
        channel: NoticeOutboxChannelEnum.MAILBOX,
      })

      expect(findFiling).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { reportId: 'report-1', parentCompanyId: null },
        }),
      )
      expect(create).toHaveBeenCalledWith(
        {
          companyId: 'company-1',
          eventType: CompanyEventTypeEnum.REPORT_NOTICE_SENT,
          actorUserId: null,
          status: CompanyStatusEnum.ACTIVE,
          reason: null,
          reportId: 'report-1',
          noticeKind: NoticeOutboxKindEnum.REPORT_DENIED,
          channel: NoticeOutboxChannelEnum.MAILBOX,
        },
        { transaction: null },
      )
    })

    it('records a failed notice’s reason code, with no actor', async () => {
      await service.emitReportSend({
        reportId: 'report-1',
        eventType: CompanyEventTypeEnum.REPORT_NOTICE_FAILED,
        noticeKind: NoticeOutboxKindEnum.REPORT_APPROVED,
        reason: 'SEND_FAILED',
      })

      expect(create).toHaveBeenCalledWith(
        expect.objectContaining({
          eventType: CompanyEventTypeEnum.REPORT_NOTICE_FAILED,
          noticeKind: NoticeOutboxKindEnum.REPORT_APPROVED,
          reason: 'SEND_FAILED',
          actorUserId: null,
          channel: null,
        }),
        { transaction: null },
      )
    })

    it('records a comment notification under the reviewer who wrote it', async () => {
      await service.emitReportSend({
        reportId: 'report-1',
        eventType: CompanyEventTypeEnum.COMMENT_NOTIFICATION_SENT,
        channel: NoticeOutboxChannelEnum.EMAIL,
        actorUserId: 'reviewer-1',
      })

      expect(create).toHaveBeenCalledWith(
        expect.objectContaining({
          eventType: CompanyEventTypeEnum.COMMENT_NOTIFICATION_SENT,
          actorUserId: 'reviewer-1',
          channel: NoticeOutboxChannelEnum.EMAIL,
          noticeKind: null,
          reason: null,
        }),
        { transaction: null },
      )
    })

    it('records nothing, and says so, when the company is gone', async () => {
      findCompany.mockResolvedValue(null)

      await service.emitReportSend({
        reportId: 'report-1',
        eventType: CompanyEventTypeEnum.REPORT_NOTICE_SENT,
      })

      expect(create).not.toHaveBeenCalled()
      expect(mockLogger.warn).toHaveBeenCalled()
    })

    it('records nothing when the report has no filing company', async () => {
      findFiling.mockResolvedValue(null)

      await service.emitReportSend({
        reportId: 'report-1',
        eventType: CompanyEventTypeEnum.REPORT_NOTICE_FAILED,
      })

      expect(create).not.toHaveBeenCalled()
      expect(mockLogger.warn).toHaveBeenCalled()
    })

    // The entry records a send; it is never a reason to fail or retry one.
    it('swallows a failed insert and logs it', async () => {
      create.mockRejectedValue(new Error('pool exhausted'))

      await expect(
        service.emitReportSend({
          reportId: 'report-1',
          eventType: CompanyEventTypeEnum.COMMENT_NOTIFICATION_SENT,
        }),
      ).resolves.toBeUndefined()
      expect(mockLogger.error).toHaveBeenCalled()
    })
  })

  describe('emitCustomEmailOutcome', () => {
    // The batch runs after its request committed; the reconcile runs inside
    // one, whose rollback must not discard an entry for a committed recipient.
    it('records the outcome under its sender, outside any transaction', async () => {
      await service.emitCustomEmailOutcome(
        'company-1',
        CompanyStatusEnum.ACTIVE,
        CompanyEventTypeEnum.CUSTOM_EMAIL_FAILED,
        'email-1',
        'Efni',
        null,
        'admin-1',
        'ekki sent',
      )

      expect(create).toHaveBeenCalledWith(
        {
          companyId: 'company-1',
          eventType: CompanyEventTypeEnum.CUSTOM_EMAIL_FAILED,
          actorUserId: 'admin-1',
          status: CompanyStatusEnum.ACTIVE,
          reason: 'Efni — ekki sent',
          channel: null,
          companyEmailId: 'email-1',
        },
        { transaction: null },
      )
    })

    it.each([NoticeOutboxChannelEnum.EMAIL, NoticeOutboxChannelEnum.MAILBOX])(
      'records the confirmed %s channel on the company event',
      async (channel) => {
        await service.emitCustomEmailOutcome(
          'company-1',
          CompanyStatusEnum.ACTIVE,
          CompanyEventTypeEnum.CUSTOM_EMAIL_SENT,
          'email-1',
          'Efni',
          channel,
        )

        expect(create.mock.calls[0][0]).toEqual(
          expect.objectContaining({
            actorUserId: null,
            reason: 'Efni',
            channel,
          }),
        )
      },
    )
  })

  describe('getByCompanyId', () => {
    const event = (id: string, reportId: string | null) => ({
      reportId,
      fromModel: (reportType: unknown) => ({ id, reportId, reportType }),
    })

    it('names the type of the report each send was about, in one lookup', async () => {
      findAll.mockResolvedValue([
        event('e1', 'report-1'),
        event('e2', 'report-1'),
        event('e3', 'report-gone'),
        event('e4', null),
      ])
      findReports.mockResolvedValue([
        { id: 'report-1', type: ReportTypeEnum.EQUALITY },
      ])

      const result = await service.getByCompanyId('company-1')

      expect(findReports).toHaveBeenCalledTimes(1)
      expect(findReports.mock.calls[0][0].where).toEqual({
        id: ['report-1', 'report-gone'],
      })
      expect(result.map((e) => e.reportType)).toEqual([
        ReportTypeEnum.EQUALITY,
        ReportTypeEnum.EQUALITY,
        null,
        null,
      ])
    })

    it('skips the lookup when no event names a report', async () => {
      findAll.mockResolvedValue([event('e1', null)])

      await service.getByCompanyId('company-1')

      expect(findReports).not.toHaveBeenCalled()
    })
  })
})
