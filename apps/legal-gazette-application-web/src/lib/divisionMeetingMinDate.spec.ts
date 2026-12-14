import { getRecallDivisionMeetingMinDate } from './divisionMeetingMinDate'

/**
 * The picker works in the browser's own time zone, so the minimum must land on
 * the same local calendar day wherever the browser is. The runtime's zone is
 * fixed when the process starts, so these assert the local day and only bite
 * when run under an offset zone:
 *
 *   TZ=Atlantic/Reykjavik / TZ=America/Los_Angeles / TZ=Pacific/Kiritimati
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
