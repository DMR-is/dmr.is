import { Module } from '@nestjs/common'
import { SequelizeModule } from '@nestjs/sequelize'

import { AwsModule } from '@dmr.is/shared-modules'

import { PublicationProviderModule } from '../publication.provider.module'
import { AdvertPublishedListener } from './advert-published.listener'
import { DivisionEndingPublishedListener } from './division-ending-published.listener'

import { AdvertModel } from '#lg-api/models/advert.model'
import { ApplicationModel } from '#lg-api/models/application.model'
import { TBRTransactionModel } from '#lg-api/models/tbr-transactions.model'
import { PriceCalculatorProviderModule } from '#lg-api/modules/advert/calculator/price-calculator.provider.module'
import { PdfProviderModule } from '#lg-api/modules/advert/pdf/pdf.provider.module'
import { TBRSharedModule } from '#lg-api/modules/tbr/tbr.shared-module'

@Module({
  imports: [
    SequelizeModule.forFeature([
      TBRTransactionModel,
      AdvertModel,
      ApplicationModel,
    ]),
    AwsModule,
    PriceCalculatorProviderModule,
    PdfProviderModule,
    PublicationProviderModule,
    TBRSharedModule,
  ],
  controllers: [],
  providers: [AdvertPublishedListener, DivisionEndingPublishedListener],
  exports: [AdvertPublishedListener, DivisionEndingPublishedListener],
})
export class PublicationListenerModule {}
