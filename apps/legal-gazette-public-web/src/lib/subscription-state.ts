import { getSubscriptionEligibility } from '@dmr.is/legal-gazette-schemas'

export type SubscriptionState =
  | 'active'
  | 'deactivated'
  | 'expired'
  | 'new'
  | 'unknown'

/**
 * Expiry runs only once the end date has passed (older API versions also
 * cleared `subscribedTo` then), and an admin deactivation only sets
 * `isActive: false`. So an inactive subscriber whose end date is still ahead
 * was deactivated mid-term, and must not be offered a paid renewal: the
 * purchase would charge again and reset the end date.
 *
 * The API sets `subscribedFrom` on the first purchase only and never clears
 * it, so an inactive subscriber who has one, with no end date ahead, had a
 * subscription that ran out. An admin deactivation after the end date has
 * passed is indistinguishable from that and also lands on `expired`.
 *
 * When the dates could not be loaded (`subscriptionUnknown`), an inactive
 * subscriber is `unknown`: without them a mid-term deactivation would read as
 * new and be offered a purchase.
 */
export const getSubscriptionState = (
  user: {
    isActive?: boolean
    subscribedFrom?: Date | string | null
    subscribedTo?: Date | string | null
    subscriptionUnknown?: boolean
  },
  now: Date = new Date(),
): SubscriptionState => {
  if (user.subscriptionUnknown) {
    return user.isActive ? 'active' : 'unknown'
  }
  const eligibility = getSubscriptionEligibility(
    { isActive: !!user.isActive, subscribedTo: user.subscribedTo ?? null },
    now,
  )
  if (eligibility !== 'eligible') {
    return eligibility
  }
  // Only a session refresh should move an active user to the renewal screen.
  if (user.isActive) {
    return 'active'
  }
  return user.subscribedFrom ? 'expired' : 'new'
}
