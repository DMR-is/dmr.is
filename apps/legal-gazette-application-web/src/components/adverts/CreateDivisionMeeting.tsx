'use client'

import addDays from 'date-fns/addDays'
import addYears from 'date-fns/addYears'
import max from 'date-fns/max'
import min from 'date-fns/min'
import { useState } from 'react'
import * as z from 'zod'

import {
  getAdvertHTMLMarkup,
  LegalGazetteHTMLTemplates,
} from '@dmr.is/legal-gazette-html'
import {
  createDivisionMeetingFields,
  createDivisionMeetingInput,
  DIVISION_MEETING_MIN_NOTICE_DAYS,
  getLatestDivisionMeetingPublishingDay,
  isDivisionMeetingNoticeSufficient,
} from '@dmr.is/legal-gazette-schemas'
import { useQuery } from '@dmr.is/trpc/client/trpc'
import { AdvertDisplay } from '@dmr.is/ui/components/AdvertDisplay/AdvertDisplay'
import { Button } from '@dmr.is/ui/components/island-is/Button'
import { GridColumn } from '@dmr.is/ui/components/island-is/GridColumn'
import { Stack } from '@dmr.is/ui/components/island-is/Stack'
import { Text } from '@dmr.is/ui/components/island-is/Text'
import { toast } from '@dmr.is/ui/components/island-is/ToastContainer'
import { Modal } from '@dmr.is/ui/components/Modal/Modal'
import {
  getEarliestPublishingDate,
  getInvalidPublishingDatesInRange,
  getNextValidPublishingDate,
} from '@dmr.is/utils-client/dateUtils'
import {
  fromCalendarDateIso,
  toCalendarDate,
  toCalendarDateIso,
  toReykjavikDateTimeIso,
} from '@dmr.is/utils-shared/date/calendarDate'
import { get } from '@dmr.is/utils-shared/lodash/get'

import { ApplicationTypeEnum } from '#src/gen/fetch/index'
import { useTRPC } from '#src/lib/trpc/client/trpc'

import { FormElement } from '../form-element/FormElement'
import { FormGroup } from '../form-group/FormGroup'

import { useMutation, useQueryClient } from '@tanstack/react-query'

const partialSchema = createDivisionMeetingFields.partial()

type Props = {
  applicationId: string
}

type FormErrors = z.core.$ZodErrorTree<
  z.infer<typeof createDivisionMeetingInput>
>

export const CreateDivisionMeeting = ({ applicationId }: Props) => {
  const trpc = useTRPC()
  const queryClient = useQueryClient()
  const [state, setState] = useState<z.infer<typeof partialSchema>>({})
  const [errors, setErrors] = useState<FormErrors | null>(null)
  const [isVisible, setIsVisible] = useState(false)

  const { data: dateData } = useQuery(
    trpc.getMininumDateForDivisionMeeting.queryOptions({
      applicationId: applicationId,
    }),
  )

  const { data: application } = useQuery(
    trpc.getApplicationById.queryOptions({ id: applicationId }),
  )
  const settlementInfo = get(
    application?.answers,
    'fields.settlementFields',
  ) as unknown as { name?: string; nationalId?: string }

  const { mutate: addDivisionMeeting, isPending: isAddingDivisionMeeting } =
    useMutation(
      trpc.addDivisionMeeting.mutationOptions({
        onSuccess: () => {
          queryClient.invalidateQueries(
            trpc.getApplicationById.queryFilter({ id: applicationId }),
          )
          toast.success('Skiptafundur stofnaður', {
            toastId: 'create-division-meeting',
          })
          setState({})
          setErrors(null)
          setIsVisible(false)
        },
        onError: () => {
          toast.error('Ekki tókst að stofna skiptafund, reyndu aftur síðar', {
            toastId: 'create-division-meeting',
          })
        },
      }),
    )

  const maxDate = getNextValidPublishingDate(addYears(new Date(), 3))

  // The advert has to run at least a week before the meeting, so the meeting
  // can be no earlier than a week after the first day it can be published.
  const publishingMinDate = getEarliestPublishingDate()
  const meetingMinDate = max([
    addDays(publishingMinDate, DIVISION_MEETING_MIN_NOTICE_DAYS),
    ...(dateData?.minDate ? [fromCalendarDateIso(dateData.minDate)] : []),
  ])
  const publishingMaxDate = state.meetingDate
    ? min([
        maxDate,
        fromCalendarDateIso(
          getLatestDivisionMeetingPublishingDay(state.meetingDate),
        ),
      ])
    : maxDate
  const invalidPublishingDates = getInvalidPublishingDatesInRange(
    publishingMinDate,
    maxDate,
  )

  const handleSetState = (
    key: keyof typeof state,
    val: (typeof state)[typeof key],
  ) => {
    setState((prev) => ({ ...prev, [key]: val }))
  }

  const clearFieldError = (
    field: keyof z.infer<typeof createDivisionMeetingFields>,
  ) => {
    setErrors((prev) =>
      prev?.properties
        ? { ...prev, properties: { ...prev.properties, [field]: undefined } }
        : prev,
    )
  }

  const handleSubmit = () => {
    const check = createDivisionMeetingInput.safeParse(state)
    if (!check.success) {
      setErrors(z.treeifyError(check.error))
      return
    }
    addDivisionMeeting({ applicationId, ...check.data })
    setErrors(null)
  }

  const disclosure = (
    <Button variant="utility" icon="add" size="small">
      Bæta við skiptafundi
    </Button>
  )

  const sharedMeetingProps = {
    meetingDate: state.meetingDate,
    publishDate: state.scheduledAt,
    meetingLocation: state.meetingLocation,
    content: state.content,
    additionalText: state.additionalText,
    signature: state.signature,
    title: `Skiptafundur - ${settlementInfo?.name}`,
    name: settlementInfo?.name,
    nationalId: settlementInfo?.nationalId,
  }

  // The template depends on the application type, so there is no preview
  // until the application has loaded.
  const preview = application
    ? getAdvertHTMLMarkup(
        application.type === ApplicationTypeEnum.RECALLBANKRUPTCY
          ? {
              templateType:
                LegalGazetteHTMLTemplates.DIVISION_MEETING_BANKRUPTCY,
              ...sharedMeetingProps,
            }
          : {
              templateType: LegalGazetteHTMLTemplates.DIVISION_MEETING_DECEASED,
              ...sharedMeetingProps,
            },
      )
    : null

  return (
    <Modal
      baseId="create-division-meeting"
      disclosure={disclosure}
      title="Bæta við skiptafundi"
      isVisible={isVisible}
      onVisibilityChange={setIsVisible}
    >
      <Stack space={1}>
        <FormGroup>
          <FormElement
            width="full"
            type="text"
            label="Frjáls texti"
            onChange={(e) => handleSetState('additionalText', e.target.value)}
          />
        </FormGroup>
        <FormGroup title="Skiptafundur">
          <FormElement
            required
            type="text"
            label="Staðsetning skiptafundar"
            hasError={!!errors?.properties?.meetingLocation?.errors.length}
            errorMessage={errors?.properties?.meetingLocation?.errors[0]}
            onChange={(e) => {
              handleSetState('meetingLocation', e.target.value)
              clearFieldError('meetingLocation')
            }}
          />
          <FormElement
            required
            type="date"
            minDate={meetingMinDate}
            maxDate={maxDate}
            label="Dagsetning og tími skiptafundar"
            showTimeInput
            timeInputLabel="Klukkan"
            hasError={!!errors?.properties?.meetingDate?.errors.length}
            errorMessage={errors?.properties?.meetingDate?.errors[0]}
            onChange={(date) => {
              const meetingDate = toReykjavikDateTimeIso(date)
              handleSetState('meetingDate', meetingDate)
              clearFieldError('meetingDate')

              // A publication day picked for an earlier meeting may now be too
              // close to it.
              if (
                state.scheduledAt &&
                !isDivisionMeetingNoticeSufficient(
                  state.scheduledAt,
                  meetingDate,
                )
              ) {
                handleSetState('scheduledAt', undefined)
              }
            }}
          />
        </FormGroup>
        <FormGroup
          title="Birting"
          subTitle="Auglýsing um skiptafund skal birt með minnst viku fyrirvara. Skiptafund um nauðasamning eða frumvarp til úthlutunar skal auglýsa með minnst tveggja vikna fyrirvara."
        >
          <FormElement
            required
            type="date"
            minDate={publishingMinDate}
            maxDate={publishingMaxDate}
            excludeDates={invalidPublishingDates}
            selected={
              state.scheduledAt ? fromCalendarDateIso(state.scheduledAt) : null
            }
            label="Dagsetning birtingar"
            hasError={!!errors?.properties?.scheduledAt?.errors.length}
            errorMessage={errors?.properties?.scheduledAt?.errors[0]}
            onChange={(date) => {
              // The picked day, not browser-local midnight, which from east of
              // UTC would publish a day early.
              handleSetState('scheduledAt', toCalendarDate(date))
              clearFieldError('scheduledAt')
            }}
          />
        </FormGroup>
        <FormGroup title="Efni auglýsingar">
          <FormElement
            width="full"
            type="editor"
            withZIndex={false}
            onChange={(val) => handleSetState('content', val || undefined)}
          />
        </FormGroup>
        <FormGroup
          title="Undirritun"
          error={errors?.properties?.signature?.errors[0]}
          subTitle={
            <Text variant="small">
              Fylla þarf út nafn, staðsetningu eða dagsetningu undirritunar{' '}
              <Text fontWeight="regular" color="red600" as="span">
                *
              </Text>
            </Text>
          }
        >
          <FormElement
            type="text"
            label="Nafn undirritara"
            onChange={(e) => {
              handleSetState('signature', {
                ...state.signature,
                name: e.target.value,
              })
              clearFieldError('signature')
            }}
          />
          <FormElement
            type="text"
            label="Staðsetning undirritunar"
            onChange={(e) => {
              handleSetState('signature', {
                ...state.signature,
                location: e.target.value,
              })
              clearFieldError('signature')
            }}
          />
          <FormElement
            type="date"
            label="Dagsetning undirritunar"
            onChange={(date) => {
              handleSetState('signature', {
                ...state.signature,
                date: toCalendarDateIso(date),
              })
              clearFieldError('signature')
            }}
          />
          <FormElement
            type="text"
            label="Fyrir hönd"
            onChange={(e) =>
              handleSetState('signature', {
                ...state.signature,
                onBehalfOf: e.target.value,
              })
            }
          />
        </FormGroup>
        <FormGroup title="Forskoðun">
          <GridColumn span="12/12">
            {preview && <AdvertDisplay html={preview} />}
          </GridColumn>
        </FormGroup>
        <FormGroup>
          <FormElement
            isLoading={isAddingDivisionMeeting}
            width="full"
            type="submit"
            buttonText="Stofna skiptafund"
            onClick={handleSubmit}
          />
        </FormGroup>
      </Stack>
    </Modal>
  )
}
