import { Module } from '@nestjs/common'
import { SequelizeModule } from '@nestjs/sequelize'

import { AdvertModel } from '#lg-api/models/advert.model'
import { CommentModel } from '#lg-api/models/comment.model'

import { StatisticsService } from './statistics.service'
import { IStatisticsService } from './statistics.service.interface'

@Module({
  imports: [SequelizeModule.forFeature([AdvertModel, CommentModel])],
  providers: [
    {
      provide: IStatisticsService,
      useClass: StatisticsService,
    },
  ],
  exports: [IStatisticsService],
})
export class StatisticsProviderModule {}
