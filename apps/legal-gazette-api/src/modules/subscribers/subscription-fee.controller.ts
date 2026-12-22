import { Controller, Get } from '@nestjs/common'

import { SubscriptionFeeDto } from './dto/subscription-fee.dto'
import { SUBSCRIPTION_AMOUNT } from './subscription-fee.config'

import { LGResponse } from '#lg-api/core/decorators/lg-response.decorator'
import { PublicController } from '#lg-api/core/decorators/public-controller.decorator'

// Public so the price list and the sign-up pages can show the fee signed out
@PublicController()
@Controller({
  path: 'subscription-fee',
  version: '1',
})
export class SubscriptionFeeController {
  @Get()
  @LGResponse({
    operationId: 'getSubscriptionFee',
    type: SubscriptionFeeDto,
  })
  getSubscriptionFee(): SubscriptionFeeDto {
    return { amount: SUBSCRIPTION_AMOUNT }
  }
}
