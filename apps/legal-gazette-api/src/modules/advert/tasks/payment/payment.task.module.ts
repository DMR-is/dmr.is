import { Module } from '@nestjs/common'
import { SequelizeModule } from '@nestjs/sequelize'

import { AdvertModel } from '#src/models/advert.model'
import { TBRTransactionModel } from '#src/models/tbr-transactions.model'
import { PriceCalculatorProviderModule } from '#src/modules/advert/calculator/price-calculator.provider.module'
import { TBRSharedModule } from '#src/modules/tbr/tbr.shared-module'

import { PgAdvisoryLockModule } from '../lock.module'
import { PaymentTaskService } from './payment.task'
import { IPaymentTaskService } from './payment.task.interface'

@Module({
  imports: [
    SequelizeModule.forFeature([TBRTransactionModel, AdvertModel]),
    PriceCalculatorProviderModule,
    TBRSharedModule,
    PgAdvisoryLockModule,
  ],
  providers: [
    {
      provide: IPaymentTaskService,
      useClass: PaymentTaskService,
    },
  ],
  exports: [IPaymentTaskService],
})
export class PaymentTaskModule {}
