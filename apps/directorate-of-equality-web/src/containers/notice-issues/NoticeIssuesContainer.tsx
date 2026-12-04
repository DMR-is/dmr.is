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

import { NoticeIssueExpandedRow } from '../../components/notice-issues/NoticeIssueExpandedRow'
import {
  EMPTY_NOTICE_ISSUE_FILTERS,
  NoticeIssueFilter,
  type NoticeIssueFilters,
} from '../../components/notice-issues/NoticeIssueFilter'
import { noticeKindLabel } from '../../components/notice-issues/noticeReason'
import { ResolveNoticeDialog } from '../../components/notice-issues/ResolveNoticeDialog'
import {
  NoticeIssueChannelEnum,
  type NoticeIssueRowDto,
  NoticeIssueStatusEnum,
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

/** The API's order: rows needing a person first. */
const STATUSES = Object.values(NoticeIssueStatusEnum)
const CHANNELS = Object.values(NoticeIssueChannelEnum)

/**
 * Notices that did not reach the company, in one table with a status tag.
 * Six columns; the rest is in the expanded row. A row that needs a person
 * offers one button, and the dialog it opens does what the row's status
 * allows: send again, or settle it against One first.
 */
export const NoticeIssuesContainer = () => {
  const trpc = useTRPC()
  const [filters, setFilters] = useState<NoticeIssueFilters>(
    EMPTY_NOTICE_ISSUE_FILTERS,
  )
  const [resolving, setResolving] = useState<NoticeIssueRowDto | null>(null)

  // Not a suspense query: one would run during the server render, which has
  // no session, and log a 401 on every load before falling back to the client.
  const { data, isPending, isError } = useQuery(
    trpc.noticeIssues.getIssues.queryOptions(),
  )

  const items = useMemo(() => data?.items ?? [], [data])
  const statusOptions = useMemo(
    () =>
      STATUSES.map((status) => ({
        value: status,
        label: t.statusLabels[status],
        count: items.filter((i) => i.status === status).length,
      })).filter((o) => o.count > 0),
    [items],
  )
  const channelOptions = useMemo(
    () =>
      CHANNELS.map((channel) => ({
        value: channel,
        label: t.channelLabels[channel],
        count: items.filter((i) => i.channel === channel).length,
      })).filter((o) => o.count > 0),
    [items],
  )
  // The list is at most a few hundred rows, so it is filtered here.
  const rows = useMemo(() => {
    const q = filters.q.trim().toLocaleLowerCase('is')
    return items.filter(
      (i) =>
        (!filters.status.length || filters.status.includes(i.status)) &&
        (!filters.channel.length || filters.channel.includes(i.channel)) &&
        (!q ||
          i.companyName?.toLocaleLowerCase('is').includes(q) ||
          i.reportIdentifier?.toLocaleLowerCase('is').includes(q)),
    )
  }, [items, filters])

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
        cell: ({ row }) =>
          t.channelLabels[row.original.channel] ?? row.original.channel,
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
                setResolving(row.original)
              }}
            >
              {t.actionButton}
            </Button>
          ) : null,
      },
    ],
    [],
  )

  if (isPending) {
    return (
      <GridContainer>
        <SkeletonLoader repeat={3} height={80} space={3} />
      </GridContainer>
    )
  }

  if (isError) {
    return (
      <GridContainer>
        <AlertMessage type="error" message={t.loadError} />
      </GridContainer>
    )
  }

  return (
    <GridContainer>
      <GridRow>
        <GridColumn span={['12/12', '12/12', '12/12', '4/12', '3/12']}>
          <NoticeIssueFilter
            filters={filters}
            statusOptions={statusOptions}
            channelOptions={channelOptions}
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
                noDataMessage={t.noData}
                layout="auto"
                getRowExpanded={(row) => <NoticeIssueExpandedRow row={row} />}
              />
            </Stack>
          </Box>
        </GridColumn>
      </GridRow>

      <ResolveNoticeDialog row={resolving} onClose={() => setResolving(null)} />
    </GridContainer>
  )
}
