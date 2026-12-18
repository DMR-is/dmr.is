import { getSubscriptionEligibility } from './subscription-eligibility'

describe('getSubscriptionEligibility', () => {
  const now = new Date('2026-03-01T12:00:00Z')
  const past = '2026-03-01T11:59:59Z'
  const future = '2026-03-01T12:00:01Z'

  it.each([
    [true, future, 'active'],
    [false, future, 'deactivated'],
    [true, now.toISOString(), 'eligible'],
    [false, now.toISOString(), 'eligible'],
    [true, past, 'eligible'],
    [false, past, 'eligible'],
  ] as const)(
    'active %s, end %s gives %s for both date formats',
    (isActive, end, expected) => {
      for (const subscribedTo of [end, new Date(end)]) {
        expect(
          getSubscriptionEligibility({ isActive, subscribedTo }, now),
        ).toBe(expected)
      }
    },
  )

  it.each([
    [true, 'active'],
    [false, 'eligible'],
  ] as const)(
    'active %s without an end date gives %s',
    (isActive, expected) => {
      expect(
        getSubscriptionEligibility({ isActive, subscribedTo: null }, now),
      ).toBe(expected)
    },
  )
})
