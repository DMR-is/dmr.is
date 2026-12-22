import { Module } from '@nestjs/common'
import { SequelizeModule } from '@nestjs/sequelize'

import { AdvertModel } from '#src/models/advert.model'
import { CommentModel } from '#src/models/comment.model'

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
