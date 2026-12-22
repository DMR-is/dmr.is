import { Module } from '@nestjs/common'
import { SequelizeModule } from '@nestjs/sequelize'

import { AwsModule } from '@dmr.is/shared-modules'

import { PdfService } from './pdf.service'

import { AdvertPublicationModel } from '#lg-api/models/advert-publication.model'

@Module({
  imports: [SequelizeModule.forFeature([AdvertPublicationModel]), AwsModule],
  controllers: [],
  providers: [PdfService],
  exports: [PdfService],
})
export class PdfProviderModule {}
