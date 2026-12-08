import { getLogger } from '@dmr.is/logging-next'
import { getQueryClient } from '@dmr.is/trpc/client/server'

import { trpc } from './trpc/client/server'
import { formatIsk } from './utils'

import 'server-only'

const logger = getLogger('getSubscriptionFee')

/**
 * The annual subscription fee as the API bills it, formatted for display
 * by formatIsk, or null when the API can't say (unreachable, or an older API
 * without the endpoint). Callers leave the amount out on null: a wrong fee
 * on the page is worse than none, so there is no hard-coded fallback.
 *
 * Formatted here on the server so client components never format it and
 * cannot disagree with the server render.
 *
 * Not fetchQueryWithHandler: its handleTRPCError turns a failure into a 404
 * or rethrows it, and a missing fee must render the page without the amount.
 */
export const getSubscriptionFee = async (): Promise<string | null> => {
  try {
    const { amount } = await getQueryClient().fetchQuery({
      ...trpc.getSubscriptionFee.queryOptions(),
      retry: false,
    })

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
