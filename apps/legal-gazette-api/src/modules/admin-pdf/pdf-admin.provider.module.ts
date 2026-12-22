import { Module } from '@nestjs/common'
import { SequelizeModule } from '@nestjs/sequelize'

import { PdfProviderModule } from '../advert/pdf/pdf.provider.module'
import { PdfAdminService } from './pdf-admin.service'
import { IPdfAdminService } from './pdf-admin.service.interface'

import { AdvertPublicationModel } from '#lg-api/models/advert-publication.model'

@Module({
  imports: [
    SequelizeModule.forFeature([AdvertPublicationModel]),
    PdfProviderModule,
  ],
  controllers: [],
  providers: [
    {
      provide: IPdfAdminService,
      useClass: PdfAdminService,
    },
  ],
  exports: [IPdfAdminService],
})
export class PdfAdminProviderModule {}
