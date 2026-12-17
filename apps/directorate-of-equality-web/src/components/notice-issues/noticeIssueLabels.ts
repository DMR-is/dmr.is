import {
  NoticeIssueKindEnum,
  type NoticeIssueRowDto,
  NoticeReasonEnum,
  type ReportTypeEnum,
} from '../../gen/fetch/types.gen'
import { noticeIssuesText } from '../../lib/text'

const t = noticeIssuesText

/** The row's reason in Icelandic; null when there is none, or the tag says it. */
export const noticeReasonLabel = (row: NoticeIssueRowDto): string | null =>
  row.reason ? t.reasonLabels[row.reason] : null

/** A FAILED notice that had nowhere to go: no email, and no open mailbox. */
export const hasNoRecipient = (row: NoticeIssueRowDto): boolean =>
  row.reason === NoticeReasonEnum.NO_RECIPIENT

/** A deadline reminder rather than a notice about a filed report. */
export const isReminder = (row: NoticeIssueRowDto): boolean =>
  row.kind === NoticeIssueKindEnum.SALARY_REPORT_DEADLINE_REMINDER ||
  row.kind === NoticeIssueKindEnum.EQUALITY_REPORT_DEADLINE_REMINDER

/** The Tegund column: the notice kind with its report type, or the reminder. */
export const noticeKindLabel = (row: NoticeIssueRowDto): string => {
  // A reminder has no entry: its kind already names the report.
  const byType: Partial<
    Record<NoticeIssueKindEnum, Record<ReportTypeEnum, string>>
  > = t.noticeKindLabels
  return (
    (row.reportType && byType[row.kind]?.[row.reportType]) ??
    t.kindLabels[row.kind]
  )
}
