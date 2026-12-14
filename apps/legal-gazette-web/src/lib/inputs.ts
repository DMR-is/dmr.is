import { isValid } from 'kennitala'
import * as z from 'zod'

import {
  commonApplicationAnswersRefined,
  editorPublishingDatesRecallSchemaRefined,
  editorPublishingDatesSchemaRefined,
  recallBankruptcyAnswersRefinedWithoutMeetingMinimum,
  recallDeceasedAnswersRefinedWithoutMeetingMinimum,
} from '@dmr.is/legal-gazette-schemas'

export const createUserInput = z.object({
  email: z.email(),
  nationalId: z.string().min(10).max(10),
  phone: z.string().optional(),
})

export const updateUserInput = z
  .object({
    userId: z.string(),
    email: z.email().optional(),
    phone: z.string().optional(),
  })
  .refine((data) => data.email || data.phone, {
    message: 'At least one of email or phone must be provided',
  })

const applicantNationalId = z.object({
  applicantNationalId: z.string().refine((val) => isValid(val), {
    message: 'Kennitala er ekki gild',
  }),
})

// Editors are exempt from the applicants' noon cutoff for same-day publishing,
// so the publishing dates are swapped for the editor variant.
export const createAdvertAndCommonApplicationInput =
  commonApplicationAnswersRefined.extend({
    ...applicantNationalId.shape,
    publishingDates: editorPublishingDatesSchemaRefined,
  })

export const createAdvertAndRecallBankruptcyApplicationInput =
  recallBankruptcyAnswersRefinedWithoutMeetingMinimum.extend({
    ...applicantNationalId.shape,
    publishingDates: editorPublishingDatesRecallSchemaRefined,
  })

export const createAdvertAndDeceasedApplicationInput =
  recallDeceasedAnswersRefinedWithoutMeetingMinimum.extend({
    ...applicantNationalId.shape,
    publishingDates: editorPublishingDatesRecallSchemaRefined,
  })

export const createSubscriberInput = z.object({
  nationalId: z.string().min(10).max(10),
  email: z.email().optional(),
  subscribedTo: z.coerce.date(),
})

export const updateSubscriberEndDateInput = z.object({
  subscriberId: z.string(),
  subscribedTo: z.coerce.date(),
})
