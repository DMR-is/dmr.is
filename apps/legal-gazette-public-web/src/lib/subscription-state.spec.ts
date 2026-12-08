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

  it('is new when subscribedFrom is missing (token issued before the field existed)', () => {
    expect(getSubscriptionState({ isActive: false })).toBe('new')
  })
})
