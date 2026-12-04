'use client'

import { Box } from '@dmr.is/ui/components/island-is/Box'
import { LinkV2 } from '@dmr.is/ui/components/island-is/LinkV2'
import { Text } from '@dmr.is/ui/components/island-is/Text'

import { type NoticeIssueRowDto } from '../../gen/fetch/types.gen'
import { useIsTablet } from '../../hooks/useIsTablet'
import { formatDateIS } from '../../lib/constants'
import { noticeIssuesText } from '../../lib/text'
import * as styles from './NoticeIssueExpandedRow.css'

const t = noticeIssuesText

type Field = { label: string; value: React.ReactNode }

/** The row's detail: everything the five columns leave out, shown when present. */
const fieldsOf = (row: NoticeIssueRowDto): Field[] => {
  const delivery = row.delivery
  const fields: (Field | null)[] = [
    row.reportId
      ? {
          label: t.details.report,
          value: (
            <LinkV2 href={`/yfirlit/${row.reportId}`} underline="normal">
              {row.reportIdentifier ?? row.reportId.slice(0, 8)}
            </LinkV2>
          ),
        }
      : null,
    { label: t.details.status, value: t.statusDescriptions[row.status] },
    row.lastError ? { label: t.details.reason, value: row.lastError } : null,
    {
      label: t.details.mailbox,
      value: delivery
        ? (t.deliveryStatusLabels[delivery.status] ?? delivery.status)
        : t.noDelivery,
    },
    delivery?.uncertainStep
      ? { label: t.details.step, value: t.stepHint[delivery.uncertainStep] }
      : null,
    delivery ? { label: t.details.attempts, value: delivery.attempts } : null,
    delivery?.lastAttemptAt
      ? {
          label: t.details.lastAttempt,
          value: formatDateIS(delivery.lastAttemptAt),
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
    </Box>
  )
}
