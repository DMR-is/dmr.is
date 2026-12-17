import { protectedProcedure, publicProcedure, router } from '../trpc'

export const subscriberRouter = router({
  getMySubscriber: protectedProcedure.query(async ({ ctx }) => {
    return await ctx.api.getMySubscriber()
  }),
  // Public: the price list and the sign-up intro are seen signed out
  getSubscriptionFee: publicProcedure.query(async ({ ctx }) => {
    return await ctx.publicApi.getSubscriptionFee()
  }),
  createSubscription: protectedProcedure.mutation(async ({ ctx }) => {
    const res = await ctx.api.createSubscription()
    return res
  }),
})
