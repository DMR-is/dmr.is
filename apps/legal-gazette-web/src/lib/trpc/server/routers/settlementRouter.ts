import * as z from 'zod'

import { protectedProcedure, router } from '../trpc'

import {
  ApplicationRequirementStatementEnum,
  SettlementType,
} from '#lg-web/gen/fetch/index'

const updateSettlementSchema = z.object({
  id: z.string(),
  liquidatorName: z.string().optional(),
  liquidatorLocation: z.string().optional(),
  settlementName: z.string().optional(),
  settlementNationalId: z.string().optional(),
  settlementAddress: z.string().optional(),
  declaredClaims: z.number().optional(),
  settlementDeadline: z.coerce.date().nullable().optional(),
  settlementDateOfDeath: z.coerce.date().nullable().optional(),
  liquidatorRecallStatementLocation: z.string().optional(),
  liquidatorRecallStatementType: z
    .enum(ApplicationRequirementStatementEnum)
    .optional(),
  type: z.enum(SettlementType).optional(),
  partnerName: z.string().nullable().optional(),
  partnerNationalId: z.string().nullable().optional(),
  partnerDateOfDeath: z.coerce.date().nullable().optional(),
})

export const settlementRouter = router({
  updateSettlementSchema: protectedProcedure
    .input(updateSettlementSchema)
    .mutation(async ({ ctx, input }) => {
      const { id, ...updateSettlementDto } = input
      return await ctx.api.updateSettlement({
        id,
        updateSettlementDto: {
          address: updateSettlementDto.settlementAddress,
          name: updateSettlementDto.settlementName,
          nationalId: updateSettlementDto.settlementNationalId,
          liquidatorLocation: updateSettlementDto.liquidatorLocation,
          liquidatorName: updateSettlementDto.liquidatorName,
          declaredClaims: updateSettlementDto.declaredClaims,
          deadline: updateSettlementDto.settlementDeadline,
          dateOfDeath: updateSettlementDto.settlementDateOfDeath,
          liquidatorRecallStatementLocation:
            updateSettlementDto.liquidatorRecallStatementLocation,
          liquidatorRecallStatementType:
            updateSettlementDto.liquidatorRecallStatementType,
          type: updateSettlementDto.type,
          partnerName: updateSettlementDto.partnerName,
          partnerNationalId: updateSettlementDto.partnerNationalId,
          partnerDateOfDeath: updateSettlementDto.partnerDateOfDeath,
        },
      })
    }),
})
