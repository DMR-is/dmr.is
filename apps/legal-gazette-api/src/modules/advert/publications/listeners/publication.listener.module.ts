import { Module } from '@nestjs/common'
import { SequelizeModule } from '@nestjs/sequelize'

import { AwsModule } from '@dmr.is/shared-modules'

import { AdvertModel } from '#src/models/advert.model'
import { ApplicationModel } from '#src/models/application.model'
import { TBRTransactionModel } from '#src/models/tbr-transactions.model'
import { PriceCalculatorProviderModule } from '#src/modules/advert/calculator/price-calculator.provider.module'
import { PdfProviderModule } from '#src/modules/advert/pdf/pdf.provider.module'
import { TBRSharedModule } from '#src/modules/tbr/tbr.shared-module'

import { PublicationProviderModule } from '../publication.provider.module'
import { AdvertPublishedListener } from './advert-published.listener'
import { DivisionEndingPublishedListener } from './division-ending-published.listener'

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
