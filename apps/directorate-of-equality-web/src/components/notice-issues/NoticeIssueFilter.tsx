'use client'

import { Box } from '@dmr.is/ui/components/island-is/Box'
import { Filter } from '@dmr.is/ui/components/island-is/Filter'
import { FilterInput } from '@dmr.is/ui/components/island-is/FilterInput'
import { FilterMultiChoice } from '@dmr.is/ui/components/island-is/FilterMultiChoice'
import { Text } from '@dmr.is/ui/components/island-is/Text'

import { useIsMobile } from '../../hooks/useIsMobile'
import { useIsTablet } from '../../hooks/useIsTablet'
import { noticeIssuesText, sharedText } from '../../lib/text'

const t = noticeIssuesText

export type NoticeIssueFilters = {
  q: string
  status: string[]
  channel: string[]
}

export const EMPTY_NOTICE_ISSUE_FILTERS: NoticeIssueFilters = {
  q: '',
  status: [],
  channel: [],
}

type Option = { value: string; label: string; count: number }

type Props = {
  filters: NoticeIssueFilters
  statusOptions: Option[]
  channelOptions: Option[]
  onChange: (filters: NoticeIssueFilters) => void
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
export const NoticeIssueFilter = ({
  filters,
  statusOptions,
  channelOptions,
  onChange,
}: Props) => {
  const { isMobile } = useIsMobile()
  const { isTablet } = useIsTablet()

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
        onFilterClear={() => onChange(EMPTY_NOTICE_ISSUE_FILTERS)}
        variant={isTablet ? 'popover' : 'default'}
        filterInput={
          <Box marginTop={3}>
            <FilterInput
              name="notice-issue-query"
              placeholder={t.filter.placeholder}
              value={filters.q}
              onChange={(q) => onChange({ ...filters, q })}
              backgroundColor="white"
            />
          </Box>
        }
      >
        <FilterMultiChoice
          labelClear={sharedText.filter.labelClear}
          singleExpand={false}
          onChange={({ categoryId, selected }) => {
            if (categoryId === 'status')
              onChange({ ...filters, status: selected })
            if (categoryId === 'channel')
              onChange({ ...filters, channel: selected })
          }}
          onClear={(categoryId) => {
            if (categoryId === 'status') onChange({ ...filters, status: [] })
            if (categoryId === 'channel') onChange({ ...filters, channel: [] })
          }}
          categories={[
            {
              id: 'status',
              label: t.columns.status,
              selected: filters.status,
              filters: statusOptions.map(withCount),
            },
            {
              id: 'channel',
              label: t.columns.channel,
              selected: filters.channel,
              filters: channelOptions.map(withCount),
            },
          ]}
        />
      </Filter>
    </Box>
  )
}
