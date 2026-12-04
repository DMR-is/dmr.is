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
import { noticeKindLabel } from '../../components/notice-issues/noticeReason'
import { ResolveNoticeDialog } from '../../components/notice-issues/ResolveNoticeDialog'
import {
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

/**
 * Notices that did not reach the company, in one table with a status tag.
 * Six columns; the rest is in the expanded row. A row that needs a person
 * offers one button, and the dialog it opens does what the row's status
 * allows: send again, or settle it against One first.
 */
export const NoticeIssuesContainer = () => {
  const trpc = useTRPC()
  const [filter, setFilter] = useState<NoticeIssueStatusEnum | null>(null)
  const [resolving, setResolving] = useState<NoticeIssueRowDto | null>(null)

  // Not a suspense query: one would run during the server render, which has
  // no session, and log a 401 on every load before falling back to the client.
  const { data, isPending, isError } = useQuery(
    trpc.noticeIssues.getIssues.queryOptions(),
  )

  const items = useMemo(() => data?.items ?? [], [data])
  const counts = useMemo(() => {
    const byStatus = new Map<NoticeIssueStatusEnum, number>()
    for (const item of items) {
      byStatus.set(item.status, (byStatus.get(item.status) ?? 0) + 1)
    }
    return byStatus
  }, [items])
  const rows = useMemo(
    () => (filter ? items.filter((i) => i.status === filter) : items),
    [items, filter],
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
        <GridColumn span="12/12">
          <Box background="white" borderRadius="large" padding={[3, 3, 4]}>
            <Stack space={3}>
              <Inline space={1} alignY="center">
                <Tag
                  variant="blue"
                  outlined={filter !== null}
                  active={filter === null}
                  onClick={() => setFilter(null)}
                >
                  {`${t.filterAll} (${items.length})`}
                </Tag>
                {STATUSES.filter((s) => counts.has(s)).map((status) => (
                  <Tag
                    key={status}
                    variant="blue"
                    outlined={filter !== status}
                    active={filter === status}
                    onClick={() => setFilter(filter === status ? null : status)}
                  >
                    {`${t.statusLabels[status]} (${counts.get(status)})`}
                  </Tag>
                ))}
              </Inline>
              {data.total > items.length && (
                <Text variant="small" fontWeight="semiBold">
                  {t.shownOf(items.length, data.total)}
                </Text>
              )}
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
