'use client'

import { useQuery } from '@dmr.is/trpc/client/trpc'
import { AlertMessage } from '@dmr.is/ui/components/island-is/AlertMessage'
import { Box } from '@dmr.is/ui/components/island-is/Box'
import { SkeletonLoader } from '@dmr.is/ui/components/island-is/SkeletonLoader'
import { Stack } from '@dmr.is/ui/components/island-is/Stack'
import { Text } from '@dmr.is/ui/components/island-is/Text'
import { Table } from '@dmr.is/ui/components/Tables/Table'

import { type RecentDeliveryDto } from '../../gen/fetch/types.gen'
import { formatDateIS } from '../../lib/constants'
import { noticeIssuesText } from '../../lib/text'
import { useTRPC } from '../../lib/trpc/client/trpc'

import { type ColumnDef } from '@tanstack/react-table'

const t = noticeIssuesText.recent

const time = (iso: string) =>
  new Date(iso).toLocaleTimeString('is-IS', {
    hour: '2-digit',
    minute: '2-digit',
  })

const COLUMNS: ColumnDef<RecentDeliveryDto>[] = [
  {
    id: 'kind',
    header: t.columns.kind,
    enableSorting: false,
    cell: ({ row }) =>
      t.deliveryKindLabels[row.original.delivery.kind] ??
      row.original.delivery.kind,
  },
  {
    accessorKey: 'companyName',
    header: t.columns.company,
    enableSorting: false,
    cell: ({ row }) => row.original.companyName ?? '',
  },
  {
    id: 'sentAt',
    header: t.columns.sentAt,
    enableSorting: false,
    cell: ({ row }) => {
      const sentAt = row.original.delivery.sentAt
      return sentAt ? `${formatDateIS(sentAt)} kl. ${time(sentAt)}` : ''
    },
  },
  {
    id: 'document',
    header: t.columns.document,
    enableSorting: false,
    cell: ({ row }) => row.original.delivery.oneDocumentItemId ?? '',
  },
]

/**
 * The latest letters that reached a mailbox, whatever the current setting.
 * Below the issues on Tilkynningar, so "did it go out?" is answered on the
 * page that lists what did not.
 */
export const MailboxRecentDeliveries = () => {
  const trpc = useTRPC()
  const { data, isPending, isError } = useQuery(
    trpc.noticeIssues.getRecent.queryOptions(),
  )

  return (
    <Box background="white" borderRadius="large" padding={[3, 3, 4]}>
      <Stack space={2}>
        <Text variant="h4" fontWeight="semiBold">
          {t.heading}
        </Text>
        {isPending ? (
          // Not the empty table: "no sends yet" would be a false negative.
          <SkeletonLoader repeat={3} height={40} space={1} />
        ) : isError ? (
          // Not "no sends yet": that would be a false negative here.
          <AlertMessage type="error" message={t.loadError} />
        ) : (
          <Table columns={COLUMNS} data={data ?? []} noDataMessage={t.noData} />
        )}
      </Stack>
    </Box>
  )
}
