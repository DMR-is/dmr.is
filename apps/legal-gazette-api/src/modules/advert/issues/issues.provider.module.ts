import { Module } from '@nestjs/common'
import { SequelizeModule } from '@nestjs/sequelize'

import { IssuesService } from './issues.service'
import { IIssuesService } from './issues.service.interface'

import { AdvertModel } from '#lg-api/models/advert.model'
import { CommentModel } from '#lg-api/models/comment.model'
import { IssueModel } from '#lg-api/models/issues.model'

@Module({
  imports: [
    SequelizeModule.forFeature([AdvertModel, CommentModel, IssueModel]),
  ],
  controllers: [],
  providers: [
    {
      provide: IIssuesService,
      useClass: IssuesService,
    },
  ],
  exports: [IIssuesService],
})
export class IssuesProviderModule {}
