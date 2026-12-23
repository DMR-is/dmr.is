import { forwardRef, Module } from '@nestjs/common'
import { SequelizeModule } from '@nestjs/sequelize'

import { AdvertModel } from '#src/models/advert.model'
import { ApplicationModel } from '#src/models/application.model'
import { AdvertProviderModule } from '#src/modules/advert/advert.provider.module'

import { RecallApplicationService } from './recall-application.service'
import { IRecallApplicationService } from './recall-application.service.interface'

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
