import { getRecallDivisionMeetingMinDate } from './divisionMeetingMinDate'

/**
 * The picker works in the browser's own time zone, so the minimum must land on
 * the same local calendar day wherever the browser is. These assert the local
 * day, which only differs from the UTC day off UTC: jest.config.ts pins this
 * project to America/Los_Angeles so CI catches a mix-up. The zone cannot be
 * changed from inside a test. To check another zone, set it in the config.
 */
const localDay = (date: Date) =>
  [date.getFullYear(), date.getMonth() + 1, date.getDate()].join('-')

describe('getRecallDivisionMeetingMinDate', () => {
  it('gives two months and a week after the first publication', () => {
    // 12 Jan + 2 months + 7 days = Friday 19 March.
    expect(
      localDay(
        getRecallDivisionMeetingMinDate([
          '2027-01-12T00:00:00.000Z',
          '2027-01-19T00:00:00.000Z',
        ]),
      ),
    ).toBe('2027-3-19')
  })

  it('moves a weekend minimum to Monday', () => {
    // 31 Dec + 2 months = 28 Feb, + 7 days = Sunday 7 March.
    expect(
      localDay(getRecallDivisionMeetingMinDate(['2026-12-31T00:00:00.000Z'])),
    ).toBe('2027-3-8')
  })
})
