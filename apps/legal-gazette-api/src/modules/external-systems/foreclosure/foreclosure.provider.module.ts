import { Module } from '@nestjs/common'
import { SequelizeModule } from '@nestjs/sequelize'

import { ForeclosureService } from './foreclosure.service'
import { IForeclosureService } from './foreclosure.service.interface'

import { AdvertModel } from '#lg-api/models/advert.model'
import { ForeclosureModel } from '#lg-api/models/foreclosure.model'
import { ForeclosurePropertyModel } from '#lg-api/models/foreclosure-property.model'
import { AdvertProviderModule } from '#lg-api/modules/advert/advert.provider.module'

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
