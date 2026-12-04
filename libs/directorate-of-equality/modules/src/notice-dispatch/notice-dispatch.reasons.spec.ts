import {
  classifyNoticeReason,
  NOTICE_REASON,
  NoticeReasonEnum,
} from './notice-dispatch.reasons'

const ID = '05bcda52-69e1-48af-be42-28ec483e2ce0'
const R = NOTICE_REASON

describe('classifyNoticeReason', () => {
  it.each([
    [R.noRecipient, NoticeReasonEnum.NO_RECIPIENT],
    [R.sendFailed, NoticeReasonEnum.SEND_FAILED],
    [R.quarantined, NoticeReasonEnum.QUARANTINED],
    [R.mailboxOff, NoticeReasonEnum.MAILBOX_OFF],
    [R.reportNotFound, NoticeReasonEnum.REPORT_NOT_FOUND],
    [R.companyNotFound, NoticeReasonEnum.COMPANY_NOT_FOUND],
    [R.denialReasonNotFound, NoticeReasonEnum.DENIAL_REASON_NOT_FOUND],
    [R.unknownKind('REPORT_X'), NoticeReasonEnum.UNKNOWN_KIND],
    [R.deliveryUncertain(ID), NoticeReasonEnum.MAILBOX_UNCERTAIN],
    [R.deliveryInterrupted(ID), NoticeReasonEnum.MAILBOX_UNCERTAIN],
    [R.deliveryInProgress(ID), NoticeReasonEnum.MAILBOX_IN_PROGRESS],
    [R.deliveryFiledWaiting(ID), NoticeReasonEnum.WAITING_FOR_ONE],
    [R.deliveryWaitsForLogin(ID), NoticeReasonEnum.WAITING_FOR_ONE],
    [R.deliveryAttemptsUsed(ID), NoticeReasonEnum.MAILBOX_ATTEMPTS_USED],
    [R.deliveryUnconfigured(ID), NoticeReasonEnum.KIND_UNCONFIGURED],
    [
      R.kindUnconfigured('EQUALITY_REPORT_DENIED'),
      NoticeReasonEnum.KIND_UNCONFIGURED,
    ],
    [
      R.oneUnavailable('Login HTTP 401 (timeout)'),
      NoticeReasonEnum.ONE_UNAVAILABLE,
    ],
    [R.notOwed('APPROVED', 'REPORT_DENIED'), NoticeReasonEnum.NOT_OWED],
    [
      R.staleButInProgress(R.notOwed('APPROVED', 'REPORT_DENIED'), ID),
      NoticeReasonEnum.MAILBOX_IN_PROGRESS,
    ],
    [
      R.staleButMayHaveReachedOne(R.notOwed('APPROVED', 'REPORT_DENIED'), ID),
      NoticeReasonEnum.MAILBOX_UNCERTAIN,
    ],
  ])('reads %s', (text, code) => {
    expect(classifyNoticeReason(text)).toBe(code)
  })

  it('has no code for no reason', () => {
    expect(classifyNoticeReason(null)).toBeNull()
    expect(classifyNoticeReason('')).toBeNull()
  })

  it('reads text it did not write as OTHER', () => {
    expect(classifyNoticeReason('fixed by hand in SQL')).toBe(
      NoticeReasonEnum.OTHER,
    )
  })
})
