import {
  createDivisionEndingInput,
  createDivisionMeetingFields,
  createDivisionMeetingInput,
  createDivisionMeetingWithIdInput,
} from '../inputs/division-meetings'
import {
  DIVISION_MEETING_NOTICE_MESSAGE,
  editorPublishingDatesRecallSchemaRefined,
  editorPublishingDatesSchemaRefined,
  getDivisionMeetingMinDay,
  getEarliestPublishingDay,
  getLatestDivisionMeetingPublishingDay,
  isDivisionMeetingNoticeSufficient,
  isDivisionMeetingOnOrAfterMinDay,
  isOnOrAfterEarliestPublishingDay,
  PUBLISHING_DATE_CUTOFF_MESSAGE,
  publishingDatesRecallSchemaRefined,
  publishingDatesSchemaRefined,
} from './publishing-dates'

// Tuesday 5 May 2026. Reykjavik is UTC+0, so every instant here is also the
// Icelandic wall clock.
const MONDAY = '2026-05-04T00:00:00.000Z'
const TUESDAY = '2026-05-05T00:00:00.000Z'
const WEDNESDAY = '2026-05-06T00:00:00.000Z'
const THURSDAY = '2026-05-07T00:00:00.000Z'

const at = (time: string) => new Date(`2026-05-05T${time}Z`)

describe('getEarliestPublishingDay', () => {
  it('is today before noon', () => {
    expect(getEarliestPublishingDay(at('00:00:00.000')).toISOString()).toBe(
      TUESDAY,
    )
    expect(getEarliestPublishingDay(at('11:59:59.999')).toISOString()).toBe(
      TUESDAY,
    )
  })

  it('is tomorrow from noon onwards', () => {
    expect(getEarliestPublishingDay(at('12:00:00.000')).toISOString()).toBe(
      WEDNESDAY,
    )
    expect(getEarliestPublishingDay(at('20:00:00.000')).toISOString()).toBe(
      WEDNESDAY,
    )
    expect(getEarliestPublishingDay(at('23:59:59.999')).toISOString()).toBe(
      WEDNESDAY,
    )
  })
})

describe('isOnOrAfterEarliestPublishingDay', () => {
  it('accepts today before noon', () => {
    expect(isOnOrAfterEarliestPublishingDay(TUESDAY, at('11:59:59.999'))).toBe(
      true,
    )
  })

  it('rejects today from noon onwards', () => {
    expect(isOnOrAfterEarliestPublishingDay(TUESDAY, at('12:00:00.000'))).toBe(
      false,
    )
    expect(isOnOrAfterEarliestPublishingDay(TUESDAY, at('20:00:00.000'))).toBe(
      false,
    )
  })

  it('reads the day from the instant, not from its time of day', () => {
    // A default picked at 15:00 on Monday lands on Tuesday 15:00. It must not
    // round up to Wednesday and slip past the cutoff on Tuesday evening.
    expect(
      isOnOrAfterEarliestPublishingDay(
        '2026-05-05T15:00:00.000Z',
        at('20:00:00.000'),
      ),
    ).toBe(false)
  })

  it('accepts tomorrow in the evening', () => {
    expect(
      isOnOrAfterEarliestPublishingDay(WEDNESDAY, at('20:00:00.000')),
    ).toBe(true)
  })

  it('rejects past days at any hour', () => {
    expect(isOnOrAfterEarliestPublishingDay(MONDAY, at('08:00:00.000'))).toBe(
      false,
    )
  })

  it('rejects an unparseable date', () => {
    expect(
      isOnOrAfterEarliestPublishingDay('not-a-date', at('08:00:00.000')),
    ).toBe(false)
  })
})

describe('publishing date schemas', () => {
  const pinClock = (date: Date) =>
    jest.useFakeTimers({ now: date, doNotFake: ['nextTick', 'setImmediate'] })

  afterEach(() => {
    jest.useRealTimers()
  })

  it('accept a same-day date before noon', () => {
    pinClock(at('11:00:00.000'))

    expect(publishingDatesSchemaRefined.safeParse([TUESDAY]).success).toBe(true)
    expect(
      publishingDatesRecallSchemaRefined.safeParse([TUESDAY, THURSDAY]).success,
    ).toBe(true)
  })

  it('reject a same-day date after noon with the cutoff message', () => {
    pinClock(at('20:00:00.000'))

    const common = publishingDatesSchemaRefined.safeParse([TUESDAY])
    const recall = publishingDatesRecallSchemaRefined.safeParse([
      TUESDAY,
      THURSDAY,
    ])

    expect(common.success).toBe(false)
    expect(common.error?.issues.map((issue) => issue.message)).toContain(
      PUBLISHING_DATE_CUTOFF_MESSAGE,
    )
    expect(recall.success).toBe(false)
    expect(recall.error?.issues.map((issue) => issue.message)).toContain(
      PUBLISHING_DATE_CUTOFF_MESSAGE,
    )
  })

  it('reject a same-day default picked in the morning and submitted after noon', () => {
    // The form's default date is `now` with its time of day. Opened at 10:30
    // and submitted at 20:00, it used to pass the old "after midnight" check.
    pinClock(at('20:00:00.000'))

    expect(
      publishingDatesSchemaRefined.safeParse(['2026-05-05T10:30:00.000Z'])
        .success,
    ).toBe(false)
  })

  it('accept the next day after noon', () => {
    pinClock(at('20:00:00.000'))

    expect(publishingDatesSchemaRefined.safeParse([WEDNESDAY]).success).toBe(
      true,
    )
  })

  it('reject a Skiptalok scheduled for today after noon', () => {
    pinClock(at('20:00:00.000'))

    const result = createDivisionEndingInput.shape.scheduledAt.safeParse(
      new Date(TUESDAY),
    )

    expect(result.success).toBe(false)
    expect(result.error?.issues[0]?.message).toBe(
      PUBLISHING_DATE_CUTOFF_MESSAGE,
    )
  })

  it('reject a Skiptafundur published today after noon', () => {
    pinClock(at('12:30:00.000'))

    const result = createDivisionMeetingFields.shape.scheduledAt.safeParse(
      new Date(TUESDAY),
    )

    expect(result.success).toBe(false)
    expect(result.error?.issues[0]?.message).toBe(
      PUBLISHING_DATE_CUTOFF_MESSAGE,
    )
  })

  it('accept a Skiptafundur published today before noon', () => {
    pinClock(at('09:00:00.000'))

    expect(
      createDivisionMeetingFields.shape.scheduledAt.safeParse(new Date(TUESDAY))
        .success,
    ).toBe(true)
  })

  it('no longer apply the cutoff to the Skiptafundur meeting date', () => {
    pinClock(at('12:30:00.000'))

    expect(
      createDivisionMeetingFields.shape.meetingDate.safeParse(
        '2026-05-05T14:00:00.000Z',
      ).success,
    ).toBe(true)
  })

  it('accept a Skiptalok scheduled for today before noon', () => {
    pinClock(at('11:00:00.000'))

    expect(
      createDivisionEndingInput.shape.scheduledAt.safeParse(new Date(TUESDAY))
        .success,
    ).toBe(true)
  })
})

describe('editor publishing date schemas', () => {
  const pinClock = (date: Date) =>
    jest.useFakeTimers({ now: date, doNotFake: ['nextTick', 'setImmediate'] })

  afterEach(() => {
    jest.useRealTimers()
  })

  it('let editors book the same day after noon', () => {
    pinClock(at('20:00:00.000'))

    expect(
      editorPublishingDatesSchemaRefined.safeParse([TUESDAY]).success,
    ).toBe(true)
    expect(
      editorPublishingDatesRecallSchemaRefined.safeParse([TUESDAY, THURSDAY])
        .success,
    ).toBe(true)
  })

  it('still reject a past day for editors', () => {
    pinClock(at('08:00:00.000'))

    expect(editorPublishingDatesSchemaRefined.safeParse([MONDAY]).success).toBe(
      false,
    )
    expect(
      editorPublishingDatesRecallSchemaRefined.safeParse([MONDAY, THURSDAY])
        .success,
    ).toBe(false)
  })

  it('keep the other publishing date rules for editors', () => {
    pinClock(at('08:00:00.000'))

    expect(
      editorPublishingDatesSchemaRefined.safeParse([THURSDAY, TUESDAY]).success,
    ).toBe(false)
    expect(
      editorPublishingDatesRecallSchemaRefined.safeParse([TUESDAY]).success,
    ).toBe(false)
  })
})

describe('skiptafundur notice', () => {
  const pinClock = (date: Date) =>
    jest.useFakeTimers({ now: date, doNotFake: ['nextTick', 'setImmediate'] })

  afterEach(() => {
    jest.useRealTimers()
  })

  const validMeeting = {
    meetingDate: '2026-05-12T14:00:00.000Z',
    scheduledAt: new Date(TUESDAY),
    meetingLocation: 'Skrifstofa skiptastjóra',
    signature: { name: 'Jón Jónsson', location: 'Reykjavík' },
  }

  it('accept exactly seven days between publication and meeting', () => {
    expect(
      isDivisionMeetingNoticeSufficient(TUESDAY, '2026-05-12T14:00:00.000Z'),
    ).toBe(true)
  })

  it('reject six days between publication and meeting', () => {
    expect(
      isDivisionMeetingNoticeSufficient(TUESDAY, '2026-05-11T23:59:00.000Z'),
    ).toBe(false)
  })

  it('count calendar days, not hours, for a late-evening meeting', () => {
    // 6 days and 23 hours after midnight is still the sixth day.
    expect(
      isDivisionMeetingNoticeSufficient(
        '2026-05-05T00:00:00.000Z',
        '2026-05-11T23:00:00.000Z',
      ),
    ).toBe(false)
    expect(
      isDivisionMeetingNoticeSufficient(
        '2026-05-05T00:00:00.000Z',
        '2026-05-12T00:30:00.000Z',
      ),
    ).toBe(true)
  })

  it('reject an unparseable date', () => {
    expect(isDivisionMeetingNoticeSufficient('not a date', TUESDAY)).toBe(false)
  })

  it('give the last publishing day a week before the meeting', () => {
    expect(
      getLatestDivisionMeetingPublishingDay(
        '2026-05-12T14:00:00.000Z',
      ).toISOString(),
    ).toBe(TUESDAY)
  })

  it('reject a skiptafundur input with less than a week of notice', () => {
    pinClock(at('09:00:00.000'))

    const result = createDivisionMeetingInput.safeParse({
      ...validMeeting,
      meetingDate: '2026-05-11T14:00:00.000Z',
    })

    expect(result.success).toBe(false)
    expect(result.error?.issues).toEqual([
      expect.objectContaining({
        path: ['scheduledAt'],
        message: DIVISION_MEETING_NOTICE_MESSAGE,
      }),
    ])
  })

  it('accept a skiptafundur input with a week of notice', () => {
    pinClock(at('09:00:00.000'))

    expect(createDivisionMeetingInput.safeParse(validMeeting).success).toBe(
      true,
    )
  })

  it('apply the notice rule to the tRPC input too', () => {
    pinClock(at('09:00:00.000'))

    const applicationId = '6f1c1f0e-1b7a-4c1e-9a7e-2f0f6f1f6f1f'

    expect(
      createDivisionMeetingWithIdInput.safeParse({
        ...validMeeting,
        applicationId,
      }).success,
    ).toBe(true)
    expect(
      createDivisionMeetingWithIdInput.safeParse({
        ...validMeeting,
        applicationId,
        meetingDate: '2026-05-11T14:00:00.000Z',
      }).success,
    ).toBe(false)
  })
})

describe('skiptafundur minimum after the recall', () => {
  const minDay = (firstPublication: string) =>
    getDivisionMeetingMinDay(firstPublication).toISOString()

  it('is two calendar months and a week after the first publication', () => {
    // 1 Dec + 2 months = 1 Feb, + 7 days = 8 Feb: 69 days, not 63.
    expect(minDay('2026-12-01T00:00:00.000Z')).toBe('2027-02-08T00:00:00.000Z')
  })

  it('clamps to the end of February in a non-leap year', () => {
    // 31 Dec + 2 months = 28 Feb 2027, + 7 days = 7 Mar.
    expect(minDay('2026-12-31T00:00:00.000Z')).toBe('2027-03-07T00:00:00.000Z')
  })

  it('clamps to the end of February in a leap year', () => {
    // 31 Dec + 2 months = 29 Feb 2028, + 7 days = 7 Mar.
    expect(minDay('2027-12-31T00:00:00.000Z')).toBe('2028-03-07T00:00:00.000Z')
  })

  it('counts from the Reykjavik day of a late-evening publication', () => {
    expect(minDay('2026-12-01T23:30:00.000Z')).toBe('2027-02-08T00:00:00.000Z')
  })

  it('allows a meeting on the minimum day, at any time of day', () => {
    expect(
      isDivisionMeetingOnOrAfterMinDay(
        '2026-12-01T10:00:00.000Z',
        '2027-02-08T09:00:00.000Z',
      ),
    ).toBe(true)
  })

  it('rejects a meeting the day before the minimum', () => {
    expect(
      isDivisionMeetingOnOrAfterMinDay(
        '2026-12-01T00:00:00.000Z',
        '2027-02-07T23:59:00.000Z',
      ),
    ).toBe(false)
  })

  it('rejects an unparseable date', () => {
    expect(
      isDivisionMeetingOnOrAfterMinDay(
        'not a date',
        '2027-02-08T09:00:00.000Z',
      ),
    ).toBe(false)
    expect(
      isDivisionMeetingOnOrAfterMinDay(
        '2026-12-01T00:00:00.000Z',
        'not a date',
      ),
    ).toBe(false)
  })
})
