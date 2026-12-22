import { Module } from '@nestjs/common'
import { SequelizeModule } from '@nestjs/sequelize'

import { PgAdvisoryLockModule } from '../lock.module'
import { PublishingTaskService } from './publishing.task'
import { IPublishingTaskService } from './publishing.task.interface'

import { AdvertModel } from '#lg-api/models/advert.model'
import { AdvertPublicationModel } from '#lg-api/models/advert-publication.model'
import { AdvertPublicationsCacheModule } from '#lg-api/modules/advert/advert-publications-cache'

@Module({
  imports: [
    AdvertPublicationsCacheModule,
    SequelizeModule.forFeature([AdvertPublicationModel, AdvertModel]),
    PgAdvisoryLockModule,
  ],
  controllers: [],
  providers: [
    {
      provide: IPublishingTaskService,
      useClass: PublishingTaskService,
    },
  ],
  exports: [IPublishingTaskService],
})
export class PublishingTaskModule {}
