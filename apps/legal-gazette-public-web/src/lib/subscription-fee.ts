import { getLogger } from '@dmr.is/logging-next'
import { getQueryClient } from '@dmr.is/trpc/client/server'

import { trpc } from './trpc/client/server'
import { formatIsk } from './utils'

import 'server-only'

const logger = getLogger('getSubscriptionFee')

// The pages showing the fee wait for it, and the API client has no request
// timeout, so a stalled API would hold them. Past this they render without it
export const FEE_TIMEOUT_MS = 2000

const withTimeout = <T>(promise: Promise<T>, ms: number): Promise<T> => {
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`No answer within ${ms} ms`)), ms)
  })
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer))
}

/**
 * The annual subscription fee as the API bills it, formatted for display
 * by formatIsk, or null when the API can't say (unreachable, too slow, or
 * an older API without the endpoint). Callers leave the amount out on null:
 * a wrong fee on the page is worse than none, so there is no hard-coded
 * fallback.
 *
 * Formatted here on the server so client components never format it and
 * cannot disagree with the server render.
 *
 * Not fetchQueryWithHandler: its handleTRPCError turns a failure into a 404
 * or rethrows it, and a missing fee must render the page without the amount.
 */
export const getSubscriptionFee = async (): Promise<string | null> => {
  try {
    const { amount } = await withTimeout(
      getQueryClient().fetchQuery({
        ...trpc.getSubscriptionFee.queryOptions(),
        retry: false,
      }),
      FEE_TIMEOUT_MS,
    )

    if (!Number.isFinite(amount)) {
      logger.warn('The API returned no usable subscription fee', { amount })
      return null
    }

    return formatIsk(amount)
  } catch (error) {
    logger.warn('Could not fetch the subscription fee', {
      error: error instanceof Error ? error.message : String(error),
    })
    return null
  }
}
