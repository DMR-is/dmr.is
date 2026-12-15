import {
  zApprovePartnerClientApplicationPath,
  zRejectPartnerClientApplicationBody,
  zRejectPartnerClientApplicationPath,
} from '../../../../gen/fetch/zod.gen'
import { protectedProcedure, router } from '../trpc'

/**
 * Applications to become a partner client, sent from island.is My Pages.
 * Approving creates the firm; both decisions are ADMIN-only in the API.
 */
export const partnerClientApplicationRouter = router({
  list: protectedProcedure.query(({ ctx }) =>
    ctx.api.getPartnerClientApplications(),
  ),

  approve: protectedProcedure
    .input(zApprovePartnerClientApplicationPath)
    .mutation(({ ctx, input }) =>
      ctx.api.approvePartnerClientApplication({ path: { id: input.id } }),
    ),

  reject: protectedProcedure
    .input(
      zRejectPartnerClientApplicationPath.extend(
        zRejectPartnerClientApplicationBody.shape,
      ),
    )
    .mutation(({ ctx, input }) =>
      ctx.api.rejectPartnerClientApplication({
        path: { id: input.id },
        body: { reason: input.reason },
      }),
    ),
})
