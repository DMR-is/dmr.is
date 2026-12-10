'use client'

import { useMemo, useState } from 'react'

import { useQuery } from '@dmr.is/trpc/client/trpc'
import { AlertMessage } from '@dmr.is/ui/components/island-is/AlertMessage'
import { Box } from '@dmr.is/ui/components/island-is/Box'
import { Button } from '@dmr.is/ui/components/island-is/Button'
import { GridColumn } from '@dmr.is/ui/components/island-is/GridColumn'
import { GridContainer } from '@dmr.is/ui/components/island-is/GridContainer'
import { GridRow } from '@dmr.is/ui/components/island-is/GridRow'
import { Inline } from '@dmr.is/ui/components/island-is/Inline'
import { SkeletonLoader } from '@dmr.is/ui/components/island-is/SkeletonLoader'
import { Stack } from '@dmr.is/ui/components/island-is/Stack'
import { Tag } from '@dmr.is/ui/components/island-is/Tag'
import { Text } from '@dmr.is/ui/components/island-is/Text'
import { Table } from '@dmr.is/ui/components/Tables/Table'

import { MailboxRecentDeliveries } from '../../components/notice-issues/MailboxRecentDeliveries'
import { NoticeIssueExpandedRow } from '../../components/notice-issues/NoticeIssueExpandedRow'
import {
  filterNoticeIssues,
  hasNoticeIssueFilters,
  NoticeIssueFilter,
  useNoticeIssueFilters,
} from '../../components/notice-issues/NoticeIssueFilter'
import { noticeKindLabel } from '../../components/notice-issues/noticeIssueLabels'
import { ResolveNoticeDialog } from '../../components/notice-issues/ResolveNoticeDialog'
import {
  type NoticeIssueRowDto,
  type NoticeIssueStatusEnum,
} from '../../gen/fetch/types.gen'
import { formatDateIS } from '../../lib/constants'
import { noticeIssuesText } from '../../lib/text'
import { useTRPC } from '../../lib/trpc/client/trpc'

import { type ColumnDef } from '@tanstack/react-table'

const t = noticeIssuesText

const STATUS_VARIANT = {
  UNCERTAIN: 'yellow',
  FAILED: 'red',
  STOPPED: 'rose',
  IN_PROGRESS: 'blue',
  HELD: 'darkerBlue',
} as const satisfies Record<NoticeIssueStatusEnum, string>

/**
 * Notices that did not reach the company, in one table with a status tag.
 * Six columns; the rest is in the expanded row. A row that needs a person
 * offers one button, and the dialog it opens does what the row's status
 * allows: send again, or settle it against One first.
 */
export const NoticeIssuesContainer = () => {
  const trpc = useTRPC()
  const [filters, setFilters] = useNoticeIssueFilters()
  // The id, not a copy: the dialog reads the row from the current list, so
  // a refetch (after a look in One in another tab) reaches it.
  const [resolvingId, setResolvingId] = useState<string | null>(null)

  // Not a suspense query: one would run during the server render, which has
  // no session, and log a 401 on every load before falling back to the client.
  const { data, isPending, isError } = useQuery(
    trpc.noticeIssues.getIssues.queryOptions(),
  )

  const items = useMemo(() => data?.items ?? [], [data])
  const rows = useMemo(
    () => filterNoticeIssues(items, filters),
    [items, filters],
  )

  const columns = useMemo<ColumnDef<NoticeIssueRowDto>[]>(
    () => [
      {
        accessorKey: 'companyName',
        header: t.columns.company,
        enableSorting: false,
        meta: { grow: true },
        cell: ({ row }) => row.original.companyName ?? '',
      },
      {
        accessorKey: 'channel',
        header: t.columns.channel,
        enableSorting: false,
        meta: { fit: true },
        cell: ({ row }) => t.channelLabels[row.original.channel],
      },
      {
        accessorKey: 'kind',
        header: t.columns.kind,
        enableSorting: false,
        cell: ({ row }) => noticeKindLabel(row.original),
      },
      {
        accessorKey: 'status',
        header: t.columns.status,
        enableSorting: false,
        meta: { fit: true },
        cell: ({ row }) => (
          <Tag variant={STATUS_VARIANT[row.original.status]} disabled>
            {t.statusLabels[row.original.status]}
          </Tag>
        ),
      },
      {
        accessorKey: 'date',
        header: t.columns.date,
        enableSorting: false,
        meta: { fit: true },
        cell: ({ row }) =>
          row.original.date ? formatDateIS(row.original.date) : '',
      },
      {
        id: 'action',
        header: t.columns.action,
        enableSorting: false,
        meta: { fit: true },
        cell: ({ row }) =>
          row.original.action ? (
            <Button
              size="small"
              variant="text"
              onClick={(e: React.MouseEvent) => {
                // The row toggles its detail on click; the button only acts.
                e.stopPropagation()
                setResolvingId(row.original.id)
              }}
            >
              {t.actionButton}
            </Button>
          ) : null,
      },
    ],
    [],
  )

  // Below the issues whatever state they are in: it has its own query, and
  // "did it go out?" must stay answerable when the issues fail to load.
  // Under the table's column beside the filter; full width when the skeleton
  // or alert above it is.
  const recentSends = (besideFilter: boolean) =>
    besideFilter ? (
      <GridRow marginTop={4}>
        <GridColumn
          span={['12/12', '12/12', '12/12', '8/12', '9/12']}
          offset={['0', '0', '0', '4/12', '3/12']}
        >
          <Box marginLeft={[0, 0, 0, 2]}>
            <MailboxRecentDeliveries />
          </Box>
        </GridColumn>
      </GridRow>
    ) : (
      <Box marginTop={4}>
        <MailboxRecentDeliveries />
      </Box>
    )

  if (isPending) {
    return (
      <GridContainer>
        <SkeletonLoader repeat={3} height={80} space={3} />
        {recentSends(false)}
      </GridContainer>
    )
  }

  if (isError) {
    return (
      <GridContainer>
        <AlertMessage type="error" message={t.loadError} />
        {recentSends(false)}
      </GridContainer>
    )
  }

  return (
    <GridContainer>
      <GridRow>
        <GridColumn span={['12/12', '12/12', '12/12', '4/12', '3/12']}>
          <NoticeIssueFilter
            items={items}
            filters={filters}
            onChange={setFilters}
          />
        </GridColumn>
        <GridColumn span={['12/12', '12/12', '12/12', '8/12', '9/12']}>
          <Box marginLeft={[0, 0, 0, 2]}>
            <Stack space={[1, 2]}>
              <Inline space={1} alignY="center">
                <Text fontWeight="semiBold">{rows.length}</Text>
                <Text>{t.resultsText}</Text>
                {data.total > items.length && (
                  <Text variant="small">
                    {`(${t.shownOf(items.length, data.total)})`}
                  </Text>
                )}
              </Inline>
              <Table
                columns={columns}
                data={rows}
                noDataMessage={
                  hasNoticeIssueFilters(filters) ? t.noFilterMatch : t.noData
                }
                layout="auto"
                getRowExpanded={(row) => <NoticeIssueExpandedRow row={row} />}
              />
            </Stack>
          </Box>
        </GridColumn>
      </GridRow>

      {recentSends(true)}

      <ResolveNoticeDialog
        row={items.find((i) => i.id === resolvingId) ?? null}
        onClose={() => setResolvingId(null)}
      />
    </GridContainer>
  )
}
