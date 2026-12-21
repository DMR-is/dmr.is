import { isDateString, isString } from 'class-validator'
import * as z from 'zod'

import {
  DIVISION_MEETING_MIN_DATE_MESSAGE,
  isDivisionMeetingOnOrAfterMinDay,
} from '../base/publishing-dates'

export const divisionMeetingSchema = z.object({
  meetingDate: z.string().nullable().optional(),
  meetingLocation: z.string().nullable().optional(),
})

export const divisionMeetingSchemaRefined = z.object({
  meetingDate: z.iso
    .datetime('Dagsetning skiptafundar er nauðsynleg')
    .refine((date) => isDateString(date), {
      message: 'Dagsetning skiptafundar er nauðsynleg',
    }),
  meetingLocation: z
    .string('Staðsetning skiptafundar er nauðsynleg')
    .refine((location) => isString(location) && location.length > 0, {
      message: 'Staðsetning skiptafundar er nauðsynleg',
    }),
})

type RecallAnswersWithMeeting = {
  publishingDates: Array<string>
  fields: { divisionMeetingFields?: { meetingDate?: string | null } }
}

/**
 * A skiptafundur set in the recall must fall on or after the minimum day
 * ({@link isDivisionMeetingOnOrAfterMinDay}). Checked at the answers level, the
 * only place that sees both the meeting date and the recall's first publishing
 * date.
 */
export const refineDivisionMeetingMinDate = (
  answers: RecallAnswersWithMeeting,
  ctx: z.RefinementCtx,
) => {
  const meetingDate = answers.fields.divisionMeetingFields?.meetingDate
  const [firstPublication] = answers.publishingDates

  if (
    !meetingDate ||
    !firstPublication ||
    isDivisionMeetingOnOrAfterMinDay(firstPublication, meetingDate)
  ) {
    return
  }

  ctx.addIssue({
    code: 'custom',
    path: ['fields', 'divisionMeetingFields', 'meetingDate'],
    message: DIVISION_MEETING_MIN_DATE_MESSAGE,
  })
}
