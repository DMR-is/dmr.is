import { getLogger } from '@dmr.is/logging-next'
import { getQueryClient } from '@dmr.is/trpc/client/server'

import { trpc } from './trpc/client/server'
import { formatIsk } from './utils'

import 'server-only'

const logger = getLogger('getSubscriptionFee')

// Shown when the API can't say. It mirrors the API's default, billed when
// LG_SUBSCRIPTION_AMOUNT is unset as it is in every deployment
// (legal-gazette-api, subscription-fee.config.ts): change the two together.
// Not in a shared lib, which nearly every app depends on and would rebuild
export const DEFAULT_SUBSCRIPTION_AMOUNT = 4500

// The pages showing the fee wait for it, and the API client has no request
// timeout, so a stalled API would hold them. Past this they show the default
export const FEE_TIMEOUT_MS = 2000

const withTimeout = <T>(promise: Promise<T>, ms: number): Promise<T> => {
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`No answer within ${ms} ms`)), ms)
  })
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer))
}

/**
 * The annual subscription fee as the API bills it, formatted for display by
 * formatIsk. The amount is always shown: when the API can't say (unreachable,
 * too slow, or an older API without the endpoint) this falls back to
 * DEFAULT_SUBSCRIPTION_AMOUNT, the amount the API bills when nothing
 * overrides it.
 *
 * Formatted here on the server so client components never format it and
 * cannot disagree with the server render.
 *
 * Not fetchQueryWithHandler: its handleTRPCError turns a failure into a 404
 * or rethrows it, and a failed fetch must still render the page.
 */
export const getSubscriptionFee = async (): Promise<string> => {
  const fallback = formatIsk(DEFAULT_SUBSCRIPTION_AMOUNT)
  try {
    const { amount } = await withTimeout(
      getQueryClient().fetchQuery({
        ...trpc.getSubscriptionFee.queryOptions(),
        retry: false,
      }),
      FEE_TIMEOUT_MS,
    )

    // The same rule the API enforces at boot: a positive whole number of krónur
    if (!Number.isSafeInteger(amount) || amount <= 0) {
      logger.warn('The API returned no usable subscription fee', { amount })
      return fallback
    }

    return formatIsk(amount)
  } catch (error) {
    logger.warn('Could not fetch the subscription fee, showing the default', {
      error: error instanceof Error ? error.message : String(error),
    })
    return fallback
  }
}
