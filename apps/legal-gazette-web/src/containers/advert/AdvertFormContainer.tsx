'use client'

import { useQuery, useSuspenseQuery } from '@dmr.is/trpc/client/trpc'
import { Box } from '@dmr.is/ui/components/island-is/Box'
import { Breadcrumbs } from '@dmr.is/ui/components/island-is/Breadcrumbs'
import { Stack } from '@dmr.is/ui/components/island-is/Stack'
import { Text } from '@dmr.is/ui/components/island-is/Text'
import { formatDate } from '@dmr.is/utils-shared/format/date'

import { AdvertFormAlert } from '#lg-web/components/alert/AdvertFormAlert'
import { AdvertBaseFields } from '#lg-web/components/field-set-items/AdvertBaseFields'
import { AdvertReadonlyFields } from '#lg-web/components/field-set-items/AdvertReadonlyFields'
import { CommentFields } from '#lg-web/components/field-set-items/CommentFields'
import { CommunicationChannelFields } from '#lg-web/components/field-set-items/CommunicationChannelFields'
import { ContentFields } from '#lg-web/components/field-set-items/ContentFields'
import { CourtAndJudgementFields } from '#lg-web/components/field-set-items/CourtAndJudgementFields'
import { CreateSignatureField } from '#lg-web/components/field-set-items/CreateSignatureField'
import { DivisionMeetingFields } from '#lg-web/components/field-set-items/DivisionMeetingFields'
import { PublicationsFields } from '#lg-web/components/field-set-items/PublicationsFields'
import { SettlementFields } from '#lg-web/components/field-set-items/SettlementFields'
import { SignatureFields } from '#lg-web/components/field-set-items/SignatureFields'
import { AdvertFormAccordion } from '#lg-web/components/Form/AdvertFormAccordion'
import { AdvertTemplateType } from '#lg-web/gen/fetch/index'
import {
  DivisionMeetingAdvertTypes,
  RecallAdvertTypes,
  Route,
} from '#lg-web/lib/constants'
import { useTRPC } from '#lg-web/lib/trpc/client/trpc'

import { RelatedAdvertsContainer } from './AdvertsRelatedContainer'

type AdvertContainerProps = {
  advertId: string
}

const mapTemplateType = (type: string): string => {
  switch (type) {
    case AdvertTemplateType.COMMON:
      return 'Almennt'
    case AdvertTemplateType.DIVISIONENDING:
      return 'Skiptalok'
    case 'DIVISION_ENDING_BANKRUPTCY':
      return 'Skiptalok þrotabús'
    case 'DIVISION_ENDING_DECEASED':
      return 'Skiptalok dánarbús'
    case AdvertTemplateType.DIVISIONMEETINGBANKRUPTCY:
      return 'Skiptafundur þrotabús'
    case AdvertTemplateType.DIVISIONMEETINGDECEASED:
      return 'Skiptafundur dánarbús'
    case AdvertTemplateType.FORECLOSURE:
      return 'Nauðungarsala'
    case AdvertTemplateType.RECALLBANKRUPTCY:
      return 'Innköllun þrotabús'
    case AdvertTemplateType.RECALLDECEASED:
      return 'Innköllun dánarbús'
  }

  return 'Óþekkt sniðmát'
}

const showFeeCode = (templateType: string) => {
  const toshow: readonly string[] = [
    AdvertTemplateType.FORECLOSURE,
    AdvertTemplateType.ADDITIONALANNOUNCEMENT,
  ]

  return toshow.includes(templateType)
}

export function AdvertFormContainer({ advertId }: AdvertContainerProps) {
  const trpc = useTRPC()
  const { data: entities } = useQuery(trpc.getAllEntities.queryOptions())

  const { data: advert } = useSuspenseQuery(
    trpc.getAdvert.queryOptions({ id: advertId }),
  )

  const isRecallAdvertType = RecallAdvertTypes.includes(advert.templateType)
  const hasDivisionMeeting = DivisionMeetingAdvertTypes.includes(
    advert.templateType,
  )

  const items = advert
    ? [
        {
          title: 'Upplýsingar um auglýsingu',
          children: (
            <AdvertReadonlyFields
              id={advert.id}
              publicationNumber={advert.publicationNumber}
              createdAt={formatDate(
                advert.createdAt,
                "dd. MMMM yyyy 'kl.' HH:mm",
              )}
              createdBy={advert.createdBy}
              createdByNationalId={advert.createdByNationalId}
              paid={!!advert.paidAt}
              totalPrice={advert.totalPrice}
              estimatedPrice={advert.estimatedPrice}
              templateType={mapTemplateType(advert.templateType)}
            />
          ),
          hidden: false,
        },
        {
          title: 'Almennar upplýsingar',
          children: (
            <AdvertBaseFields
              id={advert.id}
              canEdit={advert.canEdit}
              selectedTypeId={advert.type.id}
              selectedCategoryId={advert.category.id}
              title={advert.title ?? ''}
              additionalText={advert.additionalText ?? ''}
              showFeeCode={showFeeCode(advert.templateType)}
              feeQuantity={advert.feeQuantity}
            />
          ),
          hidden: false,
        },
        {
          title: 'Efni auglýsingar',
          children: (
            <ContentFields
              id={advert.id}
              canEdit={advert.canEdit}
              caption={advert.caption ?? ''}
              content={advert.content ?? ''}
            />
          ),
          hidden: false,
        },
        {
          title: 'Dómstóll og úrskurðardagur',
          children: (
            <CourtAndJudgementFields
              id={advert.id}
              canEdit={advert.canEdit}
              courtDistrictId={advert.courtDistrict?.id}
              courtDistricts={entities?.courtDistricts ?? []}
              judgementDate={advert.judgementDate}
            />
          ),
          hidden: !isRecallAdvertType,
        },
        {
          title: 'Upplýsingar um skiptafund',
          children: (
            <DivisionMeetingFields
              id={advert.id}
              canEdit={advert.canEdit}
              divisionMeetingLocation={advert.divisionMeetingLocation ?? ''}
              divisionMeetingDate={
                advert.divisionMeetingDate ?? new Date().toISOString()
              }
            />
          ),
          hidden: !hasDivisionMeeting,
        },
        {
          title: 'Upplýsingar um búið',
          children: advert.settlement ? (
            <SettlementFields
              advertId={advert.id}
              canEdit={advert.canEdit}
              settlement={advert.settlement}
              templateType={advert.templateType}
            />
          ) : null,
          hidden: !isRecallAdvertType,
        },
        {
          title: 'Undirritun',
          children: advert.signature ? (
            <SignatureFields
              signature={advert.signature}
              canEdit={advert.canEdit}
            />
          ) : (
            <CreateSignatureField
              advertId={advert.id}
              canEdit={advert.canEdit}
            />
          ),
          hidden: false,
        },
        {
          title: 'Birtingar',
          children: (
            <PublicationsFields
              id={advert.id}
              canEdit={advert.canEdit}
              canPublish={advert.canPublish}
              isAssignedToMe={advert.isAssignedToMe}
              publications={advert.publications}
            />
          ),
          hidden: false,
        },
        {
          title: 'Samskiptaleiðir',
          children: (
            <CommunicationChannelFields
              advertId={advert.id}
              channels={advert.communicationChannels}
            />
          ),
          hidden: false,
        },
        {
          title: 'Athugasemdir',
          children: <CommentFields id={advert.id} />,
          hidden: false,
        },
      ].filter((item) => !item.hidden)
    : []

  return (
    <Box background="white" padding={[4, 6, 8]} borderRadius="large">
      <Stack space={[3, 4]}>
        <Stack space={[2]}>
          <Breadcrumbs
            items={[
              {
                title: 'Lögbirtingablað',
                href: Route.STJORNBORD,
              },
              {
                title: 'Ritstjórn',
                href: Route.RITSTJORN,
              },
              {
                title: 'Stakt mál',
              },
            ]}
          />

          <Text variant="h2">{advert.title}</Text>
          {advert.caseId && (
            <RelatedAdvertsContainer
              caseId={advert?.caseId}
              advertId={advert.id}
            />
          )}
        </Stack>
        <AdvertFormAlert status={advert.status} canEdit={advert.canEdit} />
        <AdvertFormAccordion items={items} />
      </Stack>
    </Box>
  )
}
