// One-shot flag between a successful renewal on /skraning and the front-page
// confirmation. sessionStorage rather than a query param: a link or a reload
// cannot bring the banner back, and there is no URL to clean up.
const RENEWAL_CONFIRMED_KEY = 'lg-subscription-renewed'
// The redirect home follows within seconds. A flag older than this was never
// consumed (the front page did not render the banner) and must not surface
// on a later visit.
const MAX_AGE_MS = 5 * 60 * 1000

export const markRenewalConfirmed = () => {
  try {
    window.sessionStorage.setItem(RENEWAL_CONFIRMED_KEY, String(Date.now()))
  } catch {
    // Storage unavailable (private mode, blocked): the renewal stands, only
    // the banner is lost
  }
}

/**
 * True once, shortly after markRenewalConfirmed, then false until it is set
 * again
 */
export const consumeRenewalConfirmed = (): boolean => {
  try {
    const markedAt = Number(
      window.sessionStorage.getItem(RENEWAL_CONFIRMED_KEY),
    )
    window.sessionStorage.removeItem(RENEWAL_CONFIRMED_KEY)
    return markedAt > 0 && Date.now() - markedAt < MAX_AGE_MS
  } catch {
    return false
  }
}
