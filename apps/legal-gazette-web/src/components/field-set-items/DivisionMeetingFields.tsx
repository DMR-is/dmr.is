'use client'

import { DatePicker } from '@dmr.is/ui/components/island-is/DatePicker'
import { GridColumn } from '@dmr.is/ui/components/island-is/GridColumn'
import { GridRow } from '@dmr.is/ui/components/island-is/GridRow'
import { Input } from '@dmr.is/ui/components/island-is/Input'
import { Stack } from '@dmr.is/ui/components/island-is/Stack'
import {
  fromReykjavikDateTimeIso,
  toReykjavikDateTimeIso,
} from '@dmr.is/utils-shared/date/calendarDate'

import { useUpdateAdvert } from '#lg-web/hooks/useUpdateAdvert'

type DivisionMeetingFieldsProps = {
  id: string
  canEdit: boolean
  divisionMeetingLocation: string
  divisionMeetingDate: string
}

export const DivisionMeetingFields = ({
  id,
  canEdit,
  divisionMeetingLocation,
  divisionMeetingDate,
}: DivisionMeetingFieldsProps) => {
  const { updateDivisionMeetingLocation, updateDivisionMeetingDate } =
    useUpdateAdvert(id)

  return (
    <Stack space={[1, 2]}>
      <GridRow>
        <GridColumn span={['12/12', '6/12']}>
          <Input
            disabled={!canEdit}
            name="division-meeting-location"
            label="Staðsetning skiptafundar"
            size="sm"
            backgroundColor="blue"
            defaultValue={divisionMeetingLocation}
            onBlur={(event) =>
              updateDivisionMeetingLocation(event.target.value)
            }
          />
        </GridColumn>
        <GridColumn span={['12/12', '6/12']}>
          <DatePicker
            disabled={!canEdit}
            size="sm"
            backgroundColor="blue"
            locale="is"
            label="Dagsetning skiptafundar"
            showTimeInput
            placeholderText=""
            selected={
              divisionMeetingDate
                ? fromReykjavikDateTimeIso(divisionMeetingDate)
                : null
            }
            handleChange={(date) =>
              updateDivisionMeetingDate(toReykjavikDateTimeIso(date))
            }
          />
        </GridColumn>
      </GridRow>
    </Stack>
  )
}
