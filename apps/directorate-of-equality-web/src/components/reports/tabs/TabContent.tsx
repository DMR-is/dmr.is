'use client'

import { Box } from '@dmr.is/ui/components/island-is/Box'
import { Table } from '@dmr.is/ui/components/Tables/Table/Table'

import { Paging } from '../../../gen/fetch'
import { type Case, DETAIL_FIELDS } from '../../../lib/constants'
import { COMPANY_SIZE_LABEL, mapGender } from '../../../lib/utils'
import { DetailGrid } from '../../detail-grid/DetailGrid'

import { type ColumnDef } from '@tanstack/react-table'

const detailValue = (row: Case, key: keyof Case) =>
  key === 'companyAdminGender'
    ? mapGender(row[key])
    : key === 'employeeCount'
      ? (COMPANY_SIZE_LABEL[row[key] as keyof typeof COMPANY_SIZE_LABEL] ??
        row[key])
      : String(row[key])

const ExpandedRow = ({ row }: { row: Case }) => (
  <Box background="blue100" padding={2}>
    <DetailGrid
      fields={DETAIL_FIELDS.map(({ label, key }) => ({
        label,
        value: detailValue(row, key),
      }))}
    />
  </Box>
)

export type TabContentProps = {
  data?: Case[]
  isLoading: boolean
  columns: ColumnDef<Case>[]
  expandable?: boolean
  paging?: Paging
  onPageChange: (page: number) => void
}

export const TabContent = ({
  data = [],
  isLoading,
  columns,
  expandable,
  paging,
  onPageChange,
}: TabContentProps) => {
  return (
    <Box marginTop={2}>
      <Table
        columns={columns}
        data={data}
        loading={isLoading}
        getRowHref={(row) => `/yfirlit/${row.id}`}
        getRowExpanded={
          expandable ? (row) => <ExpandedRow row={row} /> : undefined
        }
        paging={paging}
        onPageChange={onPageChange}
        showPageSizeSelect={false}
      />
    </Box>
  )
}
