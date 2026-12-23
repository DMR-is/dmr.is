import { Module } from '@nestjs/common'
import { SequelizeModule } from '@nestjs/sequelize'

import { AdvertModel } from '#src/models/advert.model'
import { ForeclosureModel } from '#src/models/foreclosure.model'
import { ForeclosurePropertyModel } from '#src/models/foreclosure-property.model'
import { AdvertProviderModule } from '#src/modules/advert/advert.provider.module'

import { ForeclosureService } from './foreclosure.service'
import { IForeclosureService } from './foreclosure.service.interface'

@Module({
  imports: [
    AdvertProviderModule,
    SequelizeModule.forFeature([
      ForeclosureModel,
      ForeclosurePropertyModel,
      AdvertModel,
    ]),
  ],
  controllers: [],
  providers: [
    {
      provide: IForeclosureService,
      useClass: ForeclosureService,
    },
  ],
  exports: [IForeclosureService],
})
export class ForeclosureProviderModule {}
