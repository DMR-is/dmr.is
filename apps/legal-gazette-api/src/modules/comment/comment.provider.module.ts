import { Module } from '@nestjs/common'
import { SequelizeModule } from '@nestjs/sequelize'

import { AdvertModel } from '#src/models/advert.model'
import { CommentModel } from '#src/models/comment.model'
import { StatusModel } from '#src/models/status.model'
import { UserModel } from '#src/models/users.model'

import { LGNationalRegistryProviderModule } from '../national-registry/national-registry.provider.module'
import { CommentListener } from './listeners/comment.listener'
import { CommentService } from './comment.service'
import { ICommentService } from './comment.service.interface'

@Module({
  imports: [
    LGNationalRegistryProviderModule,
    SequelizeModule.forFeature([
      CommentModel,
      UserModel,
      StatusModel,
      AdvertModel,
    ]),
  ],
  providers: [
    CommentListener,
    {
      provide: ICommentService,
      useClass: CommentService,
    },
  ],
  controllers: [],
  exports: [ICommentService],
})
export class CommentProviderModule {}
