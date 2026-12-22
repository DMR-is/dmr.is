import { Module } from '@nestjs/common'
import { SequelizeModule } from '@nestjs/sequelize'

import { PgAdvisoryLockModule } from '../lock.module'
import { PaymentTaskService } from './payment.task'
import { IPaymentTaskService } from './payment.task.interface'

import { AdvertModel } from '#lg-api/models/advert.model'
import { TBRTransactionModel } from '#lg-api/models/tbr-transactions.model'
import { PriceCalculatorProviderModule } from '#lg-api/modules/advert/calculator/price-calculator.provider.module'
import { TBRSharedModule } from '#lg-api/modules/tbr/tbr.shared-module'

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
