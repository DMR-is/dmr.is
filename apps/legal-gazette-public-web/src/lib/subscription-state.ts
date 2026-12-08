export type SubscriptionState = 'active' | 'expired' | 'new'

/**
 * The API sets `subscribedFrom` on the first purchase only and never clears
 * it, so an inactive subscriber who has one had a subscription that ran out.
 * An admin deactivation also lands here, as `expired`.
 */
export const getSubscriptionState = (user: {
  isActive?: boolean
  subscribedFrom?: Date | string | null
}): SubscriptionState =>
  user.isActive ? 'active' : user.subscribedFrom ? 'expired' : 'new'
