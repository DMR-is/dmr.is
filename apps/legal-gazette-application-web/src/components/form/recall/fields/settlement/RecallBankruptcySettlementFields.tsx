import { AlertMessage } from '@dmr.is/ui/components/island-is/AlertMessage'
import { GridColumn } from '@dmr.is/ui/components/island-is/GridColumn'
import { GridRow } from '@dmr.is/ui/components/island-is/GridRow'
import { toCalendarDateIso } from '@dmr.is/utils-shared/date/calendarDate'

import { DatePickerController } from '#src/components/form/controllers/DatePickerController'
import { InputController } from '#src/components/form/controllers/InputController'
import { NationalIdLookup } from '#src/components/national-id-lookup/NationalIdLookup'
import { useSettlementLookup } from '#src/hooks/useSettlementLookup'

export const RecallBankruptcySettlementFields = () => {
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
          name="fields.settlementFields.deadlineDate"
          maxDate={new Date()}
          label="Frestdagur þrotabús"
          required
          onChange={(val) =>
            updateLocalOnly({
              fields: {
                settlementFields: {
                  deadlineDate: toCalendarDateIso(val),
                },
              },
            })
          }
        />
      </GridColumn>
      <GridColumn span={['12/12', '6/12']}>
        <InputController
          name="fields.settlementFields.name"
          label="Nafn þrotabús"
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
          label="Heimilisfang þrotabús"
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
