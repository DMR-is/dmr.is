import { getSubscriptionState } from './subscription-state'

describe('getSubscriptionState', () => {
  it('is active when the subscriber is active', () => {
    expect(
      getSubscriptionState({
        isActive: true,
        subscribedFrom: '2025-03-01T00:00:00.000Z',
      }),
    ).toBe('active')
  })

  it('is expired when inactive with a subscribedFrom Date', () => {
    expect(
      getSubscriptionState({
        isActive: false,
        subscribedFrom: new Date('2025-03-01T00:00:00.000Z'),
      }),
    ).toBe('expired')
  })

  it('is expired when inactive with a subscribedFrom ISO string', () => {
    expect(
      getSubscriptionState({
        isActive: false,
        subscribedFrom: '2025-03-01T00:00:00.000Z',
      }),
    ).toBe('expired')
  })

  it('is new when inactive and never subscribed', () => {
    expect(
      getSubscriptionState({ isActive: false, subscribedFrom: null }),
    ).toBe('new')
  })

  it('is new when subscribedFrom is missing', () => {
    expect(getSubscriptionState({ isActive: false })).toBe('new')
  })

  it('is unknown when inactive and the subscription dates could not be loaded', () => {
    expect(
      getSubscriptionState({ isActive: false, subscriptionUnknown: true }),
    ).toBe('unknown')
  })

  it('is active when active, even if the dates could not be loaded', () => {
    expect(
      getSubscriptionState({ isActive: true, subscriptionUnknown: true }),
    ).toBe('active')
  })

  describe('with an end date', () => {
    const now = new Date('2026-12-08T12:00:00.000Z')

    it('keeps the active screen until the session refreshes after expiry', () => {
      expect(
        getSubscriptionState({ isActive: true, subscribedTo: now }, now),
      ).toBe('active')
    })

    it('blocks an inactive future term even without a start date', () => {
      expect(
        getSubscriptionState(
          { isActive: false, subscribedTo: '2027-01-01' },
          now,
        ),
      ).toBe('deactivated')
    })

    it('is deactivated when inactive and the end date is still ahead (admin deactivation mid-term)', () => {
      expect(
        getSubscriptionState(
          {
            isActive: false,
            subscribedFrom: '2026-03-01T10:00:00.000Z',
            subscribedTo: '2027-03-01T10:00:00.000Z',
          },
          now,
        ),
      ).toBe('deactivated')
    })

    it('is expired when inactive and the end date was cleared by expiry', () => {
      expect(
        getSubscriptionState(
          {
            isActive: false,
            subscribedFrom: '2025-03-01T10:00:00.000Z',
            subscribedTo: null,
          },
          now,
        ),
      ).toBe('expired')
    })

    it('is expired when inactive and the end date has passed but is not cleared yet', () => {
      expect(
        getSubscriptionState(
          {
            isActive: false,
            subscribedFrom: '2025-03-01T10:00:00.000Z',
            subscribedTo: '2026-03-01T10:00:00.000Z',
          },
          now,
        ),
      ).toBe('expired')
    })

    it('is active when active with the end date ahead', () => {
      expect(
        getSubscriptionState(
          {
            isActive: true,
            subscribedFrom: '2026-03-01T10:00:00.000Z',
            subscribedTo: '2027-03-01T10:00:00.000Z',
          },
          now,
        ),
      ).toBe('active')
    })
  })
})
