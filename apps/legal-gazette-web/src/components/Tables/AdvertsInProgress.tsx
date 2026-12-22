'use client'

import { useIntl } from 'react-intl'

import { AlertMessage } from '@dmr.is/ui/components/island-is/AlertMessage'
import { Tooltip } from '@dmr.is/ui/components/island-is/Tooltip'
import { DataTable } from '@dmr.is/ui/components/Tables/DataTable'
import { formatDate } from '@dmr.is/utils-shared/format/date'

import { useFilterContext } from '#lg-web/hooks/useFilters'
import { ritstjornTableMessages } from '#lg-web/lib/messages/ritstjorn/tables'
import { useTRPC } from '#lg-web/lib/trpc/client/trpc'

import { StatusTag } from '../status-tag/StatusTag'

import { useQuery } from '@tanstack/react-query'

export const AdvertsInProgress = () => {
  const { params, setParams, handleSort } = useFilterContext()

  const { formatMessage } = useIntl()

  const trpc = useTRPC()

  const { data, isLoading, error } = useQuery(
    trpc.getAdvertsInProgress.queryOptions(
      {
        categoryId: params.categoryId,
        typeId: params.typeId,
        statusId: params.statusId,
        search: params.search,
        page: params.page,
        pageSize: params.pageSize,
        direction: params.direction ?? undefined,
        sortBy: params.sortBy ?? undefined,
      },
      { placeholderData: (prev) => prev },
    ),
  )

  const rows = data?.adverts.map((advert) => ({
    icon: advert.hasInternalComments ? (
      <Tooltip
        iconSize="medium"
        color="blue400"
        as="button"
        placement="top"
        text="Þessi auglýsing er með skráðar athugasemdir frá ritstjóra"
      />
    ) : undefined,
    birting: advert.scheduledAt
      ? formatDate(advert.scheduledAt)
      : 'Engin útgáfudagsetning skráð',
    skraning: formatDate(advert.createdAt),
    status: <StatusTag status={advert.status} />,
    tegund: advert.type.title,
    heiti: advert.title,
    sender: advert.createdBy,
    owner: advert.assignedUser?.name,
    href: `/ritstjorn/${advert.id}`,
    hasLink: true,
    openLinkInNewTab: true,
  }))

  if (error) {
    return (
      <AlertMessage
        type="error"
        title="Villa kom upp"
        message="Ekki tókst að sækja auglýsingar í vinnslu"
      />
    )
  }

  return (
    <DataTable
      noDataMessage={formatMessage(
        ritstjornTableMessages.general.noDataMessage,
      )}
      loading={isLoading}
      layout="auto"
      columns={[
        {
          field: 'icon',
          children: '',
          size: 'tiny',
        },
        {
          field: 'birting',
          children: formatMessage(ritstjornTableMessages.columns.scheduledAt),
          sortable: true,
          size: 'tiny',
          onSort: handleSort,
        },
        {
          field: 'skraning',
          children: formatMessage(ritstjornTableMessages.columns.createdAt),
          size: 'tiny',
          sortable: true,
          onSort: handleSort,
        },

        {
          field: 'status',
          children: formatMessage(ritstjornTableMessages.columns.status),
          size: 'tiny',
        },
        {
          field: 'tegund',
          children: formatMessage(ritstjornTableMessages.columns.type),
          size: 'tiny',
        },
        {
          field: 'heiti',
          children: formatMessage(ritstjornTableMessages.columns.content),
        },
        {
          field: 'owner',
          children: formatMessage(ritstjornTableMessages.columns.owner),
        },
        {
          field: 'sender',
          children: formatMessage(ritstjornTableMessages.columns.sender),
        },
      ]}
      rows={rows}
      paging={data?.paging}
      onPageChange={(page) => setParams({ page: page })}
      onPageSizeChange={(pageSize) => setParams({ pageSize: pageSize })}
      showPageSizeSelect={true}
    />
  )
}

export default AdvertsInProgress
