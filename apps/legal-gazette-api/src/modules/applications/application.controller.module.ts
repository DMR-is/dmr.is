import { Module } from '@nestjs/common'
import { SequelizeModule } from '@nestjs/sequelize'

import { AdvertModel } from '#lg-api/models/advert.model'
import { ApplicationModel } from '#lg-api/models/application.model'
import { CaseModel } from '#lg-api/models/case.model'

import { AdvertProviderModule } from '../advert/advert.provider.module'
import { PriceCalculatorProviderModule } from '../advert/calculator/price-calculator.provider.module'
import { RecallApplicationController } from './recall/recall-application.controller'
import { RecallApplicationProviderModule } from './recall/recall-application.provider.module'
import { ApplicationController } from './application.controller'
import { ApplicationProviderModule } from './application.provider.module'
@Module({
  imports: [
    AdvertProviderModule,
    RecallApplicationProviderModule,
    ApplicationProviderModule,
    PriceCalculatorProviderModule,
    SequelizeModule.forFeature([ApplicationModel, AdvertModel, CaseModel]),
  ],
  controllers: [RecallApplicationController, ApplicationController],
  exports: [],
})
export class ApplictionControllerModule {}
