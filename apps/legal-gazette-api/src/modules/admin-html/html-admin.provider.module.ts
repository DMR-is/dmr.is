import { Module } from '@nestjs/common'
import { SequelizeModule } from '@nestjs/sequelize'

import { HtmlAdminService } from './html-admin.service'
import { IHtmlAdminService } from './html-admin.service.interface'

import { AdvertPublicationModel } from '#lg-api/models/advert-publication.model'
import { BackfilledPublicationModel } from '#lg-api/models/backfilled-publication.model'

@Module({
  imports: [
    SequelizeModule.forFeature([
      AdvertPublicationModel,
      BackfilledPublicationModel,
    ]),
  ],
  providers: [
    {
      provide: IHtmlAdminService,
      useClass: HtmlAdminService,
    },
  ],
  exports: [IHtmlAdminService],
})
export class HtmlAdminProviderModule {}
