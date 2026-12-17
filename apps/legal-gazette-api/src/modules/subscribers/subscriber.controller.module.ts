import { Module } from '@nestjs/common'

import { SubscriberController } from './subscriber.controller'
import { SubscriberProviderModule } from './subscriber.provider.module'
import { SubscriptionFeeController } from './subscription-fee.controller'

@Module({
  imports: [SubscriberProviderModule],
  controllers: [SubscriberController, SubscriptionFeeController],
})
export class SubscriberControllerModule {}
