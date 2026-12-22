import { Module } from '@nestjs/common'
import { SequelizeModule } from '@nestjs/sequelize'

import { AdvertPublicationsCacheModule } from '../advert-publications-cache'
import { AdvertPublishService } from './advert-publish.service'
import { IAdvertPublishService } from './advert-publish.service.interface'

import { AdvertModel } from '#lg-api/models/advert.model'
import { AdvertPublicationModel } from '#lg-api/models/advert-publication.model'
@Module({
  imports: [
    AdvertPublicationsCacheModule,
    SequelizeModule.forFeature([AdvertModel, AdvertPublicationModel]),
  ],
  providers: [
    {
      provide: IAdvertPublishService,
      useClass: AdvertPublishService,
    },
  ],
  exports: [IAdvertPublishService],
})
export class AdvertPublishProviderModule {}
