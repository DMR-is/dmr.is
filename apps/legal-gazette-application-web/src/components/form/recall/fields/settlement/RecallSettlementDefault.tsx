'use client'

import { useState } from 'react'
import { useFormContext } from 'react-hook-form'

import { RecallApplicationWebSchema } from '@dmr.is/legal-gazette-schemas'
import { AlertMessage } from '@dmr.is/ui/components/island-is/AlertMessage'
import { GridColumn } from '@dmr.is/ui/components/island-is/GridColumn'
import { GridRow } from '@dmr.is/ui/components/island-is/GridRow'
import { toCalendarDateIso } from '@dmr.is/utils-shared/date/calendarDate'

import { DatePickerController } from '#src/components/form/controllers/DatePickerController'
import { InputController } from '#src/components/form/controllers/InputController'
import {
  NationalIdLookup,
  NationalIdLookupResults,
} from '#src/components/national-id-lookup/NationalIdLookup'
import { useUpdateApplication } from '#src/hooks/useUpdateApplication'
type ErrorState = {
  title: string
  message: string
} | null
export const RecallSettlementDefault = () => {
  const { getValues, setValue } = useFormContext<RecallApplicationWebSchema>()
  const { applicationId } = getValues('metadata')

  const { updateLocalOnly } = useUpdateApplication({
    id: applicationId,
    type: 'RECALL',
  })

  const [onLookupError, setOnLookupError] = useState<{
    title: string
    message: string
  } | null>(null)
  const [kennitalaValue, setKennitalaValue] = useState<string | null>(null)

  const onLookupErrorHandler = (error: ErrorState) => {
    setOnLookupError(error)
    if (!error) return

    // update application with nationalId even though it was not found in
    // national registry, so that user can proceed even if lookup fails.
    // The step is validated from the form values, so set it there too
    setValue('fields.settlementFields.nationalId', kennitalaValue ?? '')
    // Save to localStorage only - server sync happens on navigation
    updateLocalOnly({
      fields: {
        settlementFields: {
          nationalId: kennitalaValue,
        },
      },
    })
  }

  const onSuccessfulLookup = ({
    address,
    name,
    city,
    nationalId,
    zipCode,
  }: NationalIdLookupResults) => {
    setValue('fields.settlementFields.name', name)
    setValue(
      'fields.settlementFields.address',
      `${address}, ${zipCode} ${city}`,
    )
    setValue('fields.settlementFields.nationalId', nationalId)
    updateLocalOnly({
      fields: {
        settlementFields: {
          name: name,
          address: `${address}, ${zipCode} ${city}`,
          nationalId: nationalId,
        },
      },
    })
  }

  const resetLookupFields = () => {
    setValue('fields.settlementFields.name', '')
    setValue('fields.settlementFields.address', '')
    setValue('fields.settlementFields.nationalId', '')
    updateLocalOnly({
      fields: {
        settlementFields: {
          name: '',
          address: '',
          nationalId: '',
        },
      },
    })
  }

  return (
    <GridRow rowGap={[2, 3]}>
      {onLookupError && (
        <GridColumn span="12/12">
          <AlertMessage type="warning" {...onLookupError} />
        </GridColumn>
      )}
      <GridColumn span={['12/12', '6/12']}>
        <NationalIdLookup
          defaultValue={getValues('fields.settlementFields.nationalId') ?? ''}
          onSuccessfulLookup={onSuccessfulLookup}
          onReset={resetLookupFields}
          onError={(error: ErrorState) => {
            onLookupErrorHandler(error)
          }}
          onChange={(val) => {
            setKennitalaValue(val)
            // Set again when the lookup of the new value answers
            setValue('fields.settlementFields.nationalId', '')
            updateLocalOnly({
              fields: { settlementFields: { nationalId: '' } },
            })
          }}
        />
      </GridColumn>
      <GridColumn span={['12/12', '6/12']}>
        <DatePickerController
          name="fields.settlementFields.dateOfDeath"
          maxDate={new Date()}
          minDate={undefined}
          label="Dánardagur"
          required
          onChange={(val) => (
            updateLocalOnly({
              fields: {
                settlementFields: {
                  dateOfDeath: toCalendarDateIso(val),
                },
              },
            }),
            {
              successMessage: 'Dánardagur vistaður',
              errorMessage: 'Ekki tókst að vista dánardag',
            }
          )}
        />
      </GridColumn>
      <GridColumn span={['12/12', '6/12']}>
        <InputController
          name="fields.settlementFields.name"
          label={`Nafn dánarbús`}
          required
          onChange={(val) =>
            // Save to localStorage only - server sync happens on navigation
            updateLocalOnly({
              fields: {
                settlementFields: {
                  name: val,
                },
              },
            })
          }
        />
      </GridColumn>

      <GridColumn span={['12/12', '6/12']}>
        <InputController
          required
          name="fields.settlementFields.address"
          label="Síðasta heimilisfang"
          onChange={(val) =>
            // Save to localStorage only - server sync happens on navigation
            updateLocalOnly({
              fields: {
                settlementFields: {
                  address: val,
                },
              },
            })
          }
        />
      </GridColumn>
    </GridRow>
  )
}
