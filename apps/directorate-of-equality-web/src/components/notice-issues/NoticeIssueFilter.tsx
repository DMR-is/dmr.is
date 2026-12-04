'use client'

import {
  parseAsArrayOf,
  parseAsString,
  parseAsStringLiteral,
  useQueryStates,
} from 'nuqs'
import { useMemo } from 'react'

import { Box } from '@dmr.is/ui/components/island-is/Box'
import { Filter } from '@dmr.is/ui/components/island-is/Filter'
import { FilterInput } from '@dmr.is/ui/components/island-is/FilterInput'
import { FilterMultiChoice } from '@dmr.is/ui/components/island-is/FilterMultiChoice'
import { Text } from '@dmr.is/ui/components/island-is/Text'

import {
  NoticeIssueChannelEnum,
  type NoticeIssueRowDto,
  NoticeIssueStatusEnum,
} from '../../gen/fetch/types.gen'
import { useIsMobile } from '../../hooks/useIsMobile'
import { useIsTablet } from '../../hooks/useIsTablet'
import { noticeIssuesText, sharedText } from '../../lib/text'

const t = noticeIssuesText

const STATUSES = Object.values(NoticeIssueStatusEnum)
const CHANNELS = Object.values(NoticeIssueChannelEnum)

/** The filters, kept in the URL so a filtered list can be linked and reloaded. */
const FILTER_PARSERS = {
  q: parseAsString.withDefault(''),
  status: parseAsArrayOf(parseAsStringLiteral(STATUSES)).withDefault([]),
  channel: parseAsArrayOf(parseAsStringLiteral(CHANNELS)).withDefault([]),
}

export const useNoticeIssueFilters = () => useQueryStates(FILTER_PARSERS)

export type NoticeIssueFilters = ReturnType<typeof useNoticeIssueFilters>[0]

type Option = { value: string; label: string; count: number }

/**
 * Each value of one field present in the list, with its label and count, in
 * the enum's order. A value with no rows is offered only while selected, so
 * a filter still in force can be seen and cleared.
 */
const optionsOf = <K extends 'status' | 'channel'>(
  values: NoticeIssueRowDto[K][],
  labels: Record<NoticeIssueRowDto[K], string>,
  items: NoticeIssueRowDto[],
  key: K,
  selected: NoticeIssueRowDto[K][],
): Option[] =>
  values
    .map((value) => ({
      value,
      label: labels[value],
      count: items.filter((i) => i[key] === value).length,
    }))
    .filter((o) => o.count > 0 || selected.includes(o.value))

/** Whether any filter narrows the list. */
export const hasNoticeIssueFilters = (filters: NoticeIssueFilters): boolean =>
  !!filters.q.trim() || !!filters.status.length || !!filters.channel.length

/** The rows that pass the filters. The list is a few hundred rows at most. */
export const filterNoticeIssues = (
  items: NoticeIssueRowDto[],
  filters: NoticeIssueFilters,
): NoticeIssueRowDto[] => {
  const q = filters.q.trim().toLocaleLowerCase('is')
  return items.filter(
    (i) =>
      (!filters.status.length || filters.status.includes(i.status)) &&
      (!filters.channel.length || filters.channel.includes(i.channel)) &&
      (!q ||
        i.companyName?.toLocaleLowerCase('is').includes(q) ||
        i.reportIdentifier?.toLocaleLowerCase('is').includes(q)),
  )
}

type Props = {
  items: NoticeIssueRowDto[]
  filters: NoticeIssueFilters
  onChange: (filters: Partial<NoticeIssueFilters>) => void
}

const withCount = ({ value, label, count }: Option) => ({
  value,
  label: `${label} (${count})`,
})

/**
 * The Tilkynningar filters, laid out as Vinnslusvæði's `ReportFilter`:
 * a search field and one multi-choice group each for Staða and Leið. Only
 * options present in the list are offered, each with its count.
 */
export const NoticeIssueFilter = ({ items, filters, onChange }: Props) => {
  const { isMobile } = useIsMobile()
  const { isTablet } = useIsTablet()
  const statusOptions = useMemo(
    () => optionsOf(STATUSES, t.statusLabels, items, 'status', filters.status),
    [items, filters.status],
  )
  const channelOptions = useMemo(
    () =>
      optionsOf(CHANNELS, t.channelLabels, items, 'channel', filters.channel),
    [items, filters.channel],
  )

  return (
    <Box>
      {!isMobile && (
        <Text variant="h5" fontWeight="semiBold" marginBottom={2}>
          {t.filter.heading}
        </Text>
      )}
      <Filter
        labelClearAll={sharedText.filter.labelClearAll}
        labelOpen={sharedText.filter.labelOpen}
        labelClose={sharedText.filter.labelClose}
        labelClear={sharedText.filter.labelClear}
        labelTitle={sharedText.filter.labelTitle}
        labelResult={sharedText.filter.labelResult}
        onFilterClear={() => onChange({ q: '', status: [], channel: [] })}
        variant={isTablet ? 'popover' : 'default'}
        filterInput={
          <Box marginTop={3}>
            <FilterInput
              name="notice-issue-query"
              placeholder={t.filter.placeholder}
              value={filters.q}
              onChange={(q) => onChange({ q })}
              backgroundColor="white"
            />
          </Box>
        }
      >
        <FilterMultiChoice
          labelClear={sharedText.filter.labelClear}
          singleExpand={false}
          onChange={({ categoryId, selected }) => {
            // Kept in the enum's order, and only known values.
            if (categoryId === 'status')
              onChange({ status: STATUSES.filter((s) => selected.includes(s)) })
            if (categoryId === 'channel')
              onChange({
                channel: CHANNELS.filter((c) => selected.includes(c)),
              })
          }}
          onClear={(categoryId) => {
            if (categoryId === 'status') onChange({ status: [] })
            if (categoryId === 'channel') onChange({ channel: [] })
          }}
          categories={[
            {
              id: 'status',
              label: t.columns.status,
              // A copy: FilterMultiChoice edits the array it is given, and
              // this one may be the parser's shared default.
              selected: [...filters.status],
              filters: statusOptions.map(withCount),
            },
            {
              id: 'channel',
              label: t.columns.channel,
              // A copy: FilterMultiChoice edits the array it is given, and
              // this one may be the parser's shared default.
              selected: [...filters.channel],
              filters: channelOptions.map(withCount),
            },
          ]}
        />
      </Filter>
    </Box>
  )
}
