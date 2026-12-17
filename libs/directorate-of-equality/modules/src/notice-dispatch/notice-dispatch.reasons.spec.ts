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
      NoticeReasonEnum.NOT_OWED_IN_ONE,
    ],
  ])('reads %s', (text, code) => {
    expect(classifyNoticeReason(text)).toBe(code)
  })

  // Stored rows keep their text, so these are frozen literals rather than
  // builder output: rewording a builder must not change how old rows read.
  // A reworded builder keeps its old text classifying (LEGACY_PATTERNS).
  it.each([
    ['no usable contact or admin email', NoticeReasonEnum.NO_RECIPIENT],
    ['send failed', NoticeReasonEnum.SEND_FAILED],
    ['the filing company is quarantined', NoticeReasonEnum.QUARANTINED],
    ['mailbox delivery is off', NoticeReasonEnum.MAILBOX_OFF],
    ['report not found', NoticeReasonEnum.REPORT_NOT_FOUND],
    ['filing company not found', NoticeReasonEnum.COMPANY_NOT_FOUND],
    ['denial reason not found', NoticeReasonEnum.DENIAL_REASON_NOT_FOUND],
    ['unknown kind REPORT_X', NoticeReasonEnum.UNKNOWN_KIND],
    [
      `mailbox delivery ${ID} is UNCERTAIN; check One before repeating anything`,
      NoticeReasonEnum.MAILBOX_UNCERTAIN,
    ],
    [
      `mailbox delivery ${ID} was interrupted mid-call; check One before repeating anything`,
      NoticeReasonEnum.MAILBOX_UNCERTAIN,
    ],
    [
      `mailbox delivery ${ID} is in progress`,
      NoticeReasonEnum.MAILBOX_IN_PROGRESS,
    ],
    [
      `mailbox delivery ${ID} has a document in One that is not sent; waiting for ONESYSTEMS_ENABLED`,
      NoticeReasonEnum.WAITING_FOR_ONE,
    ],
    [
      `mailbox delivery ${ID} waits for OneSystems Login to succeed`,
      NoticeReasonEnum.WAITING_FOR_ONE,
    ],
    [
      `mailbox delivery ${ID} used all its attempts`,
      NoticeReasonEnum.MAILBOX_ATTEMPTS_USED,
    ],
    [
      `mailbox delivery ${ID} already reached One but its kind has no case template or island.is classification; waiting for them in mailbox-delivery.kinds.ts`,
      NoticeReasonEnum.KIND_UNCONFIGURED,
    ],
    [
      'mailbox kind EQUALITY_REPORT_DENIED has no case template or island.is classification; waiting for them in mailbox-delivery.kinds.ts',
      NoticeReasonEnum.KIND_UNCONFIGURED,
    ],
    [
      'OneSystems is unavailable (Login HTTP 401); waiting for Login to succeed',
      NoticeReasonEnum.ONE_UNAVAILABLE,
    ],
    [
      'report is APPROVED; a REPORT_DENIED notice is no longer owed',
      NoticeReasonEnum.NOT_OWED,
    ],
    [
      `report is APPROVED; a REPORT_DENIED notice is no longer owed, but mailbox delivery ${ID} is in progress`,
      NoticeReasonEnum.MAILBOX_IN_PROGRESS,
    ],
    [
      `report is APPROVED; a REPORT_DENIED notice is no longer owed, but mailbox delivery ${ID} may have reached One; check One`,
      NoticeReasonEnum.NOT_OWED_IN_ONE,
    ],
    // Before #1658.
    [
      'mailbox kind EQUALITY_REPORT_DENIED has no case template; waiting for it in mailbox-delivery.kinds.ts',
      NoticeReasonEnum.KIND_UNCONFIGURED,
    ],
    [
      `mailbox delivery ${ID} already reached One but its kind has no case template; waiting for it in mailbox-delivery.kinds.ts`,
      NoticeReasonEnum.KIND_UNCONFIGURED,
    ],
  ])('reads stored text %s', (text, code) => {
    expect(classifyNoticeReason(text)).toBe(code)
  })

  it('matches whole reasons only', () => {
    expect(classifyNoticeReason('send failed twice')).toBe(
      NoticeReasonEnum.OTHER,
    )
    expect(classifyNoticeReason('note: report not found')).toBe(
      NoticeReasonEnum.OTHER,
    )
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
