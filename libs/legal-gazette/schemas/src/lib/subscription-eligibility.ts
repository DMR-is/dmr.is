export const getSubscriptionEligibility = (
  {
    isActive,
    subscribedTo,
  }: {
    isActive: boolean
    subscribedTo: Date | string | null
  },
  now: Date,
) => {
  if (isActive && subscribedTo === null) {
    return 'active'
  }
  if (subscribedTo && new Date(subscribedTo) > now) {
    return isActive ? 'active' : 'deactivated'
  }
  return 'eligible'
}
