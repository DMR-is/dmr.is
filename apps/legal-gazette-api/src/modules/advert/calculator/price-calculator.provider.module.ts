/* eslint-disable @typescript-eslint/no-non-null-assertion */
import { forwardRef, Module } from '@nestjs/common'
import { SequelizeModule } from '@nestjs/sequelize'

import { PriceCalculatorService } from './price-calculator.service'
import { IPriceCalculatorService } from './price-calculator.service.interface'

import { AdvertModel } from '#lg-api/models/advert.model'
import { TBRCompanySettingsModel } from '#lg-api/models/tbr-company-settings.model'
import { TypeModel } from '#lg-api/models/type.model'
import { ApplicationProviderModule } from '#lg-api/modules/applications/application.provider.module'

@Module({
  imports: [
    SequelizeModule.forFeature([
      AdvertModel,
      TypeModel,
      TBRCompanySettingsModel,
    ]),
    forwardRef(() => ApplicationProviderModule),
  ],
  providers: [
    {
      provide: IPriceCalculatorService,
      useClass: PriceCalculatorService,
    },
  ],
  exports: [IPriceCalculatorService],
})
export class PriceCalculatorProviderModule {}
