import * as z from 'zod'

const MS_PER_DAY = 24 * 60 * 60 * 1000

/**
 * Same-day publishing closes at noon, Reykjavik time. Atlantic/Reykjavik is
 * UTC+0 all year round, so both the cutoff and the calendar day are read in UTC,
 * which is also how the publishing task buckets `scheduledAt` into days.
 *
 * Mirrored in @dmr.is/utils-client dateUtils for the date pickers; keep in step.
 */
export const SAME_DAY_PUBLISHING_CUTOFF_HOUR = 12

export const PUBLISHING_DATE_CUTOFF_MESSAGE =
  'Birtingardagur má ekki vera liðinn og birting samdægurs er aðeins möguleg ef auglýsing berst fyrir kl. 12:00'

const toReykjavikDay = (date: Date) => Math.floor(date.getTime() / MS_PER_DAY)

/**
 * The first calendar day (as UTC midnight) an advert submitted at `now` can be
 * published on: today before noon, tomorrow from noon onwards.
 *
 * Weekends and holidays are left to the date pickers, which exclude them.
 */
export const getEarliestPublishingDay = (now: Date = new Date()): Date => {
  const today = toReykjavikDay(now)
  const earliest =
    now.getUTCHours() >= SAME_DAY_PUBLISHING_CUTOFF_HOUR ? today + 1 : today

  return new Date(earliest * MS_PER_DAY)
}

/**
 * Whether `date` falls on or after {@link getEarliestPublishingDay}. The day is
 * the Reykjavik day of the instant, i.e. the day the publishing task will
 * publish it on.
 */
export const isOnOrAfterEarliestPublishingDay = (
  date: Date | string,
  now: Date = new Date(),
): boolean => {
  const day = toReykjavikDay(new Date(date))

  if (Number.isNaN(day)) {
    return false
  }

  return day >= toReykjavikDay(getEarliestPublishingDay(now))
}

/**
 * A skiptafundur advertised in Lögbirtingablaðið must run at least a week
 * before the meeting (lög 21/1991 um gjaldþrotaskipti, 79. gr. 3. mgr.). The
 * same rule is applied to dánarbú. Meetings on a nauðasamningur or a frumvarp
 * til úthlutunar need two weeks (151. and 159. gr.), but the form does not ask
 * what the meeting is for, so that is left to the skiptastjóri.
 */
export const DIVISION_MEETING_MIN_NOTICE_DAYS = 7

export const DIVISION_MEETING_NOTICE_MESSAGE =
  'Auglýsing um skiptafund skal birt með minnst viku fyrirvara'

/**
 * Whether a skiptafundur published on `publishingDate` gives at least
 * {@link DIVISION_MEETING_MIN_NOTICE_DAYS} days' notice of a meeting at
 * `meetingDate`, counted in Reykjavik calendar days.
 */
export const isDivisionMeetingNoticeSufficient = (
  publishingDate: Date | string,
  meetingDate: Date | string,
): boolean => {
  const publishingDay = toReykjavikDay(new Date(publishingDate))
  const meetingDay = toReykjavikDay(new Date(meetingDate))

  if (Number.isNaN(publishingDay) || Number.isNaN(meetingDay)) {
    return false
  }

  return meetingDay - publishingDay >= DIVISION_MEETING_MIN_NOTICE_DAYS
}

/**
 * The last calendar day (as UTC midnight) a skiptafundur at `meetingDate` can
 * be published on.
 */
export const getLatestDivisionMeetingPublishingDay = (
  meetingDate: Date | string,
): Date =>
  new Date(
    (toReykjavikDay(new Date(meetingDate)) - DIVISION_MEETING_MIN_NOTICE_DAYS) *
      MS_PER_DAY,
  )

const DIVISION_MEETING_MIN_MONTHS = 2

const DIVISION_MEETING_MIN_EXTRA_DAYS = 7

export const DIVISION_MEETING_MIN_DATE_MESSAGE =
  'Skiptafundur má ekki vera fyrr en tveimur mánuðum og einni viku eftir fyrstu birtingu innköllunar'

/**
 * The first calendar day (as UTC midnight) any skiptafundur of an estate,
 * þrotabú or dánarbú, can be held on: two calendar months and a week after the
 * recall's first publication. The rule is on the estate's first meeting, and a
 * meeting dated earlier would be held first, so it binds every meeting,
 * whether set in the recall or advertised on its own afterwards.
 *
 * A month from the 31st ends on the last day of a shorter month. This is the
 * legal minimum only: weekends and holidays are left to the date pickers.
 */
export const getDivisionMeetingMinDay = (
  firstPublication: Date | string,
): Date => {
  const publication = new Date(
    toReykjavikDay(new Date(firstPublication)) * MS_PER_DAY,
  )
  const year = publication.getUTCFullYear()
  const month = publication.getUTCMonth() + DIVISION_MEETING_MIN_MONTHS
  const lastDayOfMonth = new Date(Date.UTC(year, month + 1, 0)).getUTCDate()
  const day = Math.min(publication.getUTCDate(), lastDayOfMonth)

  return new Date(
    Date.UTC(year, month, day) + DIVISION_MEETING_MIN_EXTRA_DAYS * MS_PER_DAY,
  )
}

/**
 * Whether a skiptafundur at `meetingDate` falls on or after
 * {@link getDivisionMeetingMinDay}, counted in Reykjavik calendar days.
 */
export const isDivisionMeetingOnOrAfterMinDay = (
  firstPublication: Date | string,
  meetingDate: Date | string,
): boolean => {
  const meetingDay = toReykjavikDay(new Date(meetingDate))
  const minDay = toReykjavikDay(getDivisionMeetingMinDay(firstPublication))

  if (Number.isNaN(meetingDay) || Number.isNaN(minDay)) {
    return false
  }

  return meetingDay >= minDay
}

const validateFuture = (dates: string[]) => {
  const now = new Date()
  return dates.every((date) => isOnOrAfterEarliestPublishingDay(date, now))
}

const validateOrder = (dates: string[]) => {
  return dates.every((date, index) => {
    if (index === 0) return true
    const previousDate = new Date(dates[index - 1])
    const currentDate = new Date(date)
    return currentDate > previousDate
  })
}

const validateMinimumDaysBetween = (dates: string[]) => {
  return dates.every((date, index) => {
    if (index === 0) return true
    const previousDate = new Date(dates[index - 1])
    const currentDate = new Date(date)

    previousDate.setHours(0, 0, 0, 0)
    currentDate.setHours(0, 0, 0, 0)

    const timeDifference = currentDate.getTime() - previousDate.getTime()
    const daysDifference = timeDifference / (1000 * 60 * 60 * 24)
    return daysDifference >= 1
  })
}

// Editors in Ritstjórn may still book the same day after noon: the cutoff is an
// intake rule for applicants, not for staff pushing through an urgent advert.
const validateNotPast = (dates: string[]) => {
  const today = toReykjavikDay(new Date())
  return dates.every((date) => {
    const day = toReykjavikDay(new Date(date))
    return !Number.isNaN(day) && day >= today
  })
}

type DayCheck = { validate: (dates: string[]) => boolean; message: string }

const applicantDayCheck: DayCheck = {
  validate: validateFuture,
  message: PUBLISHING_DATE_CUTOFF_MESSAGE,
}

const editorDayCheck: DayCheck = {
  validate: validateNotPast,
  message: 'Birtingardagar mega ekki vera liðnir',
}

const buildPublishingDatesSchema = ({ validate, message }: DayCheck) =>
  z
    .array(z.iso.datetime(), {
      error: 'Að minnsta kosti einn birtingardagur verður að vera til staðar',
    })
    .min(1, {
      error: 'Að minnsta kosti einn birtingardagur verður að vera til staðar',
    })
    .max(3, {
      error: 'Hámark þrír birtingardagar mega vera til staðar',
    })
    .refine(validate, { message })
    .refine(validateOrder, {
      message: 'Birtingardagar verða vera í réttri röð',
    })
    .refine(validateMinimumDaysBetween, {
      message:
        'Að minnsta kosti einn dagur verður að vera á milli birtingardaga',
    })

const buildPublishingDatesRecallSchema = ({ validate, message }: DayCheck) =>
  z
    .array(z.iso.datetime(), {
      error: 'Að minnsta kosti tveir birtingardagar verða að vera til staðar',
    })
    .min(2, {
      error: 'Að minnsta kosti tveir birtingardagar verða að vera til staðar',
    })
    .max(3, {
      error: 'Hámark þrír birtingardagar mega vera til staðar',
    })
    .refine(
      (dates) => {
        return dates.length >= 2 && dates.length <= 3
      },
      {
        message:
          'Að minnsta kosti tveir og mest þrír birtingardagar verða að vera til staðar',
      },
    )
    .refine(validate, { message })
    .refine(validateMinimumDaysBetween, {
      message:
        'Að minnsta kosti einn dagur verður að vera á milli birtingardaga',
    })
    .refine(validateOrder, {
      message: 'Birtingardagar verða vera í réttri röð',
    })

export const publishingDatesSchema = z.array(z.iso.datetime()).optional()

export const publishingDatesSchemaRefined =
  buildPublishingDatesSchema(applicantDayCheck)

export const publishingDatesRecallSchemaRefined =
  buildPublishingDatesRecallSchema(applicantDayCheck)

export const editorPublishingDatesSchemaRefined =
  buildPublishingDatesSchema(editorDayCheck)

export const editorPublishingDatesRecallSchemaRefined =
  buildPublishingDatesRecallSchema(editorDayCheck)
