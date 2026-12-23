'use client'

import addYears from 'date-fns/addYears'
import { useState } from 'react'
import * as z from 'zod'

import {
  getAdvertHTMLMarkup,
  LegalGazetteHTMLTemplates,
  toPossessiveCourtDistrict,
} from '@dmr.is/legal-gazette-html'
import { createDivisionEndingInput } from '@dmr.is/legal-gazette-schemas'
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
  toCalendarDate,
  toCalendarDateIso,
} from '@dmr.is/utils-shared/date/calendarDate'
import { get } from '@dmr.is/utils-shared/lodash/get'

import { ApplicationTypeEnum } from '#src/gen/fetch/index'
import { useTRPC } from '#src/lib/trpc/client/trpc'

import { FormElement } from '../form-element/FormElement'
import { FormGroup } from '../form-group/FormGroup'

import { useMutation, useQueryClient } from '@tanstack/react-query'
const partialSchema = createDivisionEndingInput.partial()

type Props = {
  applicationId: string
}
type FormErrors = z.core.$ZodErrorTree<
  z.infer<typeof createDivisionEndingInput>
>

export const CreateDivisionEnding = ({ applicationId }: Props) => {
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

  const { mutate: addDivisionEnding, isPending: isAddingDivisionEnding } =
    useMutation(
      trpc.addDivisionEnding.mutationOptions({
        onSuccess: () => {
          queryClient.invalidateQueries(
            trpc.getApplicationById.queryFilter({ id: applicationId }),
          )
          setState({})
          setErrors(null)
          toast.success('Skiptalok bætt við og sent í birtingu')
          setIsVisible(false)
        },
        onError: () => {
          toast.error('Ekki tókst að bæta skiptaloki við, reyndu aftur síðar')
        },
      }),
    )

  const { data: application } = useQuery(
    trpc.getApplicationById.queryOptions({ id: applicationId }),
  )
  const settlementInfo = get(
    application?.answers,
    'fields.settlementFields',
  ) as unknown as { name?: string; nationalId?: string }

  const courtDistrictInfo = get(
    application?.answers,
    'fields.courtAndJudgmentFields',
  ) as unknown as { courtDistrict?: { title?: string }; judgmentDate?: string }

  const minDate = getEarliestPublishingDate(
    dateData?.minDate ? new Date(dateData.minDate) : undefined,
  )
  const maxDate = getNextValidPublishingDate(addYears(new Date(), 3))
  const invalidPublishingDates = getInvalidPublishingDatesInRange(
    minDate,
    maxDate,
  )

  const preview = getAdvertHTMLMarkup({
    templateType:
      application?.type === ApplicationTypeEnum.RECALLDECEASED
        ? LegalGazetteHTMLTemplates.DIVISION_ENDING_DECEASED
        : LegalGazetteHTMLTemplates.DIVISION_ENDING_BANKRUPTCY,
    signature: state.signature,
    endingDate: state.endingDate,
    title: 'Skiptalok',
    publishDate: state.scheduledAt,
    additionalText: state.additionalText,
    content: state.content,
    settlementDeclaredClaims: state.declaredClaims,
    courtDistrict: toPossessiveCourtDistrict(
      courtDistrictInfo?.courtDistrict?.title,
    ),
    judgementDate: courtDistrictInfo?.judgmentDate,
    settlementName: settlementInfo?.name,
    settlementNationalId: settlementInfo?.nationalId,
  })

  const handleSetState = (
    key: keyof typeof state,
    val: (typeof state)[typeof key],
  ) => {
    setState((prev) => ({ ...prev, [key]: val }))
  }

  const handleSubmit = () => {
    const check = createDivisionEndingInput.safeParse(state)
    if (!check.success) {
      const errorTree = z.treeifyError(check.error)
      setErrors(errorTree)
      return
    }

    addDivisionEnding({
      applicationId: applicationId,
      ...check.data,
    })

    setErrors(null)
  }

  const disclosure = (
    <Button variant="utility" icon="add" size="small">
      Bæta við skiptalokum
    </Button>
  )

  return (
    <Modal
      baseId="create-division-ending"
      disclosure={disclosure}
      title="Bæta við skiptalokum"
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
        <FormGroup title="Mikilvægar dagsetningar">
          <FormElement
            required={true}
            type="date"
            appearInline={false}
            label="Dagsetning skiptaloka"
            hasError={!!errors?.properties?.endingDate?.errors.length}
            errorMessage={errors?.properties?.endingDate?.errors[0]}
            onChange={(date) => {
              // Snapped the same way the server snaps it, so the preview below
              // cannot name a different day from the advert that gets published.
              handleSetState('endingDate', toCalendarDate(date))
              setErrors((prev) =>
                prev?.properties
                  ? {
                      ...prev,
                      properties: { ...prev.properties, endingDate: undefined },
                    }
                  : prev,
              )
            }}
          />
          <FormElement
            required={true}
            type="date"
            minDate={minDate}
            maxDate={maxDate}
            excludeDates={invalidPublishingDates}
            label="Dagsetning birtingar"
            hasError={!!errors?.properties?.scheduledAt?.errors.length}
            errorMessage={errors?.properties?.scheduledAt?.errors[0]}
            onChange={(date) => {
              // The picked day, as for endingDate above: local midnight from a
              // browser east of UTC would otherwise publish a day early.
              handleSetState('scheduledAt', toCalendarDate(date))
              setErrors((prev) =>
                prev?.properties
                  ? {
                      ...prev,
                      properties: {
                        ...prev.properties,
                        scheduledAt: undefined,
                      },
                    }
                  : prev,
              )
            }}
          />
        </FormGroup>
        <FormGroup
          title={
            <>
              Hvernig var skiptum lokið{' '}
              <Text fontWeight="regular" color="red600" as="span">
                *
              </Text>
            </>
          }
        >
          <FormElement
            width="full"
            type="editor"
            withZIndex={false}
            error={errors?.properties?.content?.errors[0]}
            onChange={(val) => {
              handleSetState('content', val || undefined)
              setErrors((prev) =>
                prev?.properties
                  ? {
                      ...prev,
                      properties: { ...prev.properties, content: undefined },
                    }
                  : prev,
              )
            }}
          />
        </FormGroup>
        <FormGroup title="Lýstar kröfur búsins">
          <FormElement
            type="text"
            inputType="number"
            label="Lýstar kröfur"
            placeholder="Sláðu inn upphæð ef á við"
            onChange={(e) => {
              const parsed = parseInt(e.target.value)
              if (isNaN(parsed)) {
                return handleSetState('declaredClaims', undefined)
              }
              return handleSetState('declaredClaims', parsed)
            }}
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
              setErrors((prev) =>
                prev?.properties
                  ? {
                      ...prev,
                      properties: { ...prev.properties, signature: undefined },
                    }
                  : prev,
              )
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
              setErrors((prev) =>
                prev?.properties
                  ? {
                      ...prev,
                      properties: { ...prev.properties, signature: undefined },
                    }
                  : prev,
              )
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
              setErrors((prev) =>
                prev?.properties
                  ? {
                      ...prev,
                      properties: { ...prev.properties, signature: undefined },
                    }
                  : prev,
              )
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
            <AdvertDisplay html={preview} />
          </GridColumn>
        </FormGroup>
        <FormGroup>
          <FormElement
            isLoading={isAddingDivisionEnding}
            width="full"
            type="submit"
            buttonText="Staðfesta og senda inn til birtingar"
            onClick={handleSubmit}
          />
        </FormGroup>
      </Stack>
    </Modal>
  )
}
