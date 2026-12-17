import { getDivisionMeetingMinDay } from '@dmr.is/legal-gazette-schemas'
import { getNextValidPublishingDate } from '@dmr.is/utils-client/dateUtils'
import { fromCalendarDateIso } from '@dmr.is/utils-shared/date/calendarDate'

/**
 * The earliest day the recall form's meeting picker offers: the next
 * publishing day on or after the skiptafundur minimum, or the next publishing
 * day when no publishing date is chosen yet.
 *
 * The minimum is a UTC-midnight calendar day and the picker works in local
 * time, so it is moved to local midnight of the same day first. West of UTC it
 * would otherwise fall on the evening before.
 */
export const getRecallDivisionMeetingMinDate = (
  recallDates: Array<string>,
): Date =>
  recallDates.length
    ? getNextValidPublishingDate(
        fromCalendarDateIso(getDivisionMeetingMinDay(recallDates[0])),
      )
    : getNextValidPublishingDate()
