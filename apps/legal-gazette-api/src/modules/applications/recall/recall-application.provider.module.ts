import { forwardRef, Module } from '@nestjs/common'
import { SequelizeModule } from '@nestjs/sequelize'

import { RecallApplicationService } from './recall-application.service'
import { IRecallApplicationService } from './recall-application.service.interface'

import { AdvertModel } from '#lg-api/models/advert.model'
import { ApplicationModel } from '#lg-api/models/application.model'
import { AdvertProviderModule } from '#lg-api/modules/advert/advert.provider.module'

@Module({
  imports: [
    SequelizeModule.forFeature([AdvertModel, ApplicationModel]),
    // Closes the Advert -> PriceCalculator -> Application -> Recall -> Advert
    // module cycle; the other three legs already use forwardRef.
    forwardRef(() => AdvertProviderModule),
  ],
  providers: [
    {
      provide: IRecallApplicationService,
      useClass: RecallApplicationService,
    },
  ],
  exports: [IRecallApplicationService],
})
export class RecallApplicationProviderModule {}
