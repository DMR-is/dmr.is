import { isDateString, isString } from 'class-validator'
import * as z from 'zod'

import {
  FIRST_DIVISION_MEETING_MESSAGE,
  isFirstDivisionMeetingDateAllowed,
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
 * A skiptafundur set in the recall is the estate's first, so it may not be
 * held before two months and a week after the recall's first publication.
 * Checked at the answers level, the only place that sees both dates.
 */
export const refineFirstDivisionMeetingDate = (
  answers: RecallAnswersWithMeeting,
  ctx: z.RefinementCtx,
) => {
  const meetingDate = answers.fields.divisionMeetingFields?.meetingDate
  const [firstPublication] = answers.publishingDates

  if (
    !meetingDate ||
    !firstPublication ||
    isFirstDivisionMeetingDateAllowed(firstPublication, meetingDate)
  ) {
    return
  }

  ctx.addIssue({
    code: 'custom',
    path: ['fields', 'divisionMeetingFields', 'meetingDate'],
    message: FIRST_DIVISION_MEETING_MESSAGE,
  })
}
