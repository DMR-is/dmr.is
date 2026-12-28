'use client'

import { AlertMessage } from '@dmr.is/ui/components/island-is/AlertMessage'
import { GridColumn } from '@dmr.is/ui/components/island-is/GridColumn'
import { GridRow } from '@dmr.is/ui/components/island-is/GridRow'
import { toCalendarDateIso } from '@dmr.is/utils-shared/date/calendarDate'

import { DatePickerController } from '#src/components/form/controllers/DatePickerController'
import { InputController } from '#src/components/form/controllers/InputController'
import { NationalIdLookup } from '#src/components/national-id-lookup/NationalIdLookup'
import { useSettlementLookup } from '#src/hooks/useSettlementLookup'

export const RecallSettlementDefault = () => {
  const { lookupError, lookupProps, updateLocalOnly } = useSettlementLookup()

  return (
    <GridRow rowGap={[2, 3]}>
      {lookupError && (
        <GridColumn span="12/12">
          <AlertMessage type="warning" {...lookupError} />
        </GridColumn>
      )}
      <GridColumn span={['12/12', '6/12']}>
        <NationalIdLookup {...lookupProps} />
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
