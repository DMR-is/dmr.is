'use client'

import { Box } from '@dmr.is/ui/components/island-is/Box'
import { Button } from '@dmr.is/ui/components/island-is/Button'
import { LinkV2 } from '@dmr.is/ui/components/island-is/LinkV2'
import { Text } from '@dmr.is/ui/components/island-is/Text'

import { type NoticeIssueRowDto } from '../../gen/fetch/types.gen'
import { useIsTablet } from '../../hooks/useIsTablet'
import { formatDateIS } from '../../lib/constants'
import { noticeIssuesText } from '../../lib/text'
import * as styles from './NoticeIssueExpandedRow.css'
import { noticeReason } from './noticeReason'

const t = noticeIssuesText

type Field = { label: string; value: React.ReactNode }

/** Where a delivery stood in One, worth saying only when it got part-way. */
const PART_WAY = ['CASE_CREATED', 'DOCUMENT_CREATED']

/**
 * The row's detail: facts the columns leave out, each shown only when
 * present. Nothing here repeats the status tag; what to do is in the dialog.
 */
const fieldsOf = (row: NoticeIssueRowDto): Field[] => {
  const delivery = row.delivery
  const reason = noticeReason(row.lastError)
  const fields: (Field | null)[] = [
    row.reportIdentifier
      ? { label: t.details.report, value: row.reportIdentifier }
      : null,
    reason ? { label: t.details.reason, value: reason } : null,
    delivery && PART_WAY.includes(delivery.status)
      ? {
          label: t.details.mailbox,
          value: t.deliveryStatusLabels[delivery.status] ?? delivery.status,
        }
      : null,
    delivery?.oneCaseNumber
      ? { label: t.details.caseNumber, value: delivery.oneCaseNumber }
      : null,
    delivery?.oneDocumentItemId
      ? { label: t.details.documentId, value: delivery.oneDocumentItemId }
      : null,
    delivery?.sentAt
      ? { label: t.details.sentAt, value: formatDateIS(delivery.sentAt) }
      : null,
    delivery ? { label: t.details.attempts, value: delivery.attempts } : null,
    delivery?.lastAttemptAt
      ? {
          label: t.details.lastAttempt,
          value: formatDateIS(delivery.lastAttemptAt),
        }
      : null,
    delivery?.lastErrorNumber
      ? { label: t.details.errorNumber, value: delivery.lastErrorNumber }
      : null,
  ]
  return fields.filter((f): f is Field => f !== null)
}

export const NoticeIssueExpandedRow = ({ row }: { row: NoticeIssueRowDto }) => {
  const { isTablet } = useIsTablet()

  return (
    <Box background="blue100" padding={2}>
      <div className={styles.grid}>
        {fieldsOf(row).map(({ label, value }, index) => (
          <Box
            key={label}
            background={
              (isTablet ? index % 2 : Math.floor(index / 2) % 2) === 0
                ? 'white'
                : 'blue100'
            }
            padding={1}
            className={styles.item}
          >
            <Box display="flex">
              <div className={styles.label}>
                <Text variant="small" fontWeight="semiBold">
                  {label}
                </Text>
              </div>
              <Text variant="small">{value}</Text>
            </Box>
          </Box>
        ))}
      </div>
      {row.reportId && (
        <Box marginTop={2}>
          {/* The anchor navigates and takes focus; the button is only the
              app's text-link styling, so it stays out of the tab order. */}
          <LinkV2 href={`/yfirlit/${row.reportId}`}>
            <Button variant="text" size="small" icon="arrowForward" unfocusable>
              {t.openReport}
            </Button>
          </LinkV2>
        </Box>
      )}
    </Box>
  )
}
