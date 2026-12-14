import { DIVISION_MEETING_MIN_DATE_MESSAGE } from '../base/publishing-dates'
import { ApplicationRequirementStatementEnum } from '../constants'
import {
  recallBankruptcyAnswersRefined,
  recallBankruptcyAnswersRefinedWithoutMeetingMinimum,
} from './bankruptcy'
import {
  recallDeceasedAnswersRefined,
  recallDeceasedAnswersRefinedWithoutMeetingMinimum,
} from './deceased'

// First publication Tuesday 1 December 2026, so a skiptafundur may be
// held from Monday 8 February 2027.
const FIRST_PUBLICATION = '2026-12-01T00:00:00.000Z'
const ON_MINIMUM = '2027-02-08T13:00:00.000Z'
const DAY_BEFORE_MINIMUM = '2027-02-07T13:00:00.000Z'

const MEETING_DATE_PATH = ['fields', 'divisionMeetingFields', 'meetingDate']

const settlementFields = {
  name: 'Jón Jónsson',
  nationalId: '0101302399',
  address: 'Gata 1',
  liquidatorName: 'Skiptastjóri',
  liquidatorLocation: 'Reykjavík',
  recallRequirementStatementType:
    ApplicationRequirementStatementEnum.LIQUIDATORLOCATION,
  recallRequirementStatementLocation: 'Reykjavík',
}

const answers = (
  divisionMeetingFields: Record<string, unknown> | undefined,
  settlementOverrides: Record<string, unknown>,
) => ({
  prequisitesAccepted: true,
  publishingDates: [FIRST_PUBLICATION, '2026-12-08T00:00:00.000Z'],
  signature: { name: 'Skiptastjóri' },
  communicationChannels: [{ email: 'skiptastjori@example.com' }],
  fields: {
    courtAndJudgmentFields: {
      courtDistrict: {
        id: '00000000-0000-4000-8000-000000000000',
        title: 'Héraðsdómur Reykjavíkur',
        slug: 'heradsdomur-reykjavikur',
      },
      judgmentDate: '2026-11-20T00:00:00.000Z',
    },
    divisionMeetingFields,
    settlementFields: { ...settlementFields, ...settlementOverrides },
  },
})

const bankruptcy = (meetingDate?: string) =>
  answers(
    { meetingDate, meetingLocation: 'Skrifstofa skiptastjóra' },
    { deadlineDate: '2026-11-15T00:00:00.000Z' },
  )

const deceased = (meetingDate?: string) =>
  answers(meetingDate ? { meetingDate } : undefined, {
    dateOfDeath: '2026-10-01T00:00:00.000Z',
  })

describe('skiptafundur in the recall', () => {
  // The publishing dates are checked against the clock.
  beforeEach(() => {
    jest.useFakeTimers({
      now: new Date('2026-12-01T08:00:00.000Z'),
      doNotFake: ['nextTick', 'setImmediate'],
    })
  })

  afterEach(() => {
    jest.useRealTimers()
  })

  const issuesAtMeetingDate = (result: {
    error?: { issues: Array<{ path: PropertyKey[]; message: string }> }
  }) =>
    (result.error?.issues ?? [])
      .filter((issue) => issue.path.join('.') === MEETING_DATE_PATH.join('.'))
      .map((issue) => issue.message)

  describe('þrotabú', () => {
    it('accepts a meeting two months and a week after the first publication', () => {
      expect(
        recallBankruptcyAnswersRefined.safeParse(bankruptcy(ON_MINIMUM)),
      ).toEqual(expect.objectContaining({ success: true }))
    })

    it('rejects a meeting the day before that', () => {
      const result = recallBankruptcyAnswersRefined.safeParse(
        bankruptcy(DAY_BEFORE_MINIMUM),
      )

      expect(result.success).toBe(false)
      expect(issuesAtMeetingDate(result)).toEqual([
        DIVISION_MEETING_MIN_DATE_MESSAGE,
      ])
    })

    it('still requires a meeting date', () => {
      const result = recallBankruptcyAnswersRefined.safeParse(bankruptcy())

      expect(result.success).toBe(false)
      expect(issuesAtMeetingDate(result)).toEqual([
        'Dagsetning skiptafundar er nauðsynleg',
      ])
    })
  })

  describe('dánarbú', () => {
    it('accepts a recall without a meeting', () => {
      expect(recallDeceasedAnswersRefined.safeParse(deceased())).toEqual(
        expect.objectContaining({ success: true }),
      )
    })

    it('accepts a meeting two months and a week after the first publication', () => {
      expect(
        recallDeceasedAnswersRefined.safeParse(deceased(ON_MINIMUM)),
      ).toEqual(expect.objectContaining({ success: true }))
    })

    it('rejects a meeting the day before that', () => {
      const result = recallDeceasedAnswersRefined.safeParse(
        deceased(DAY_BEFORE_MINIMUM),
      )

      expect(result.success).toBe(false)
      expect(issuesAtMeetingDate(result)).toEqual([
        DIVISION_MEETING_MIN_DATE_MESSAGE,
      ])
    })
  })

  // Ritstjórn's own recall form builds on these; the minimum-date check is
  // left to the applicant flow.
  describe('without the minimum-date check', () => {
    it('accepts an early meeting', () => {
      expect(
        recallBankruptcyAnswersRefinedWithoutMeetingMinimum.safeParse(
          bankruptcy(DAY_BEFORE_MINIMUM),
        ).success,
      ).toBe(true)
      expect(
        recallDeceasedAnswersRefinedWithoutMeetingMinimum.safeParse(
          deceased(DAY_BEFORE_MINIMUM),
        ).success,
      ).toBe(true)
    })
  })
})
