import { Module } from '@nestjs/common'
import { SequelizeModule } from '@nestjs/sequelize'

import { AwsModule } from '@dmr.is/shared-modules'

import { AdvertPublicationModel } from '#src/models/advert-publication.model'

import { PdfService } from './pdf.service'
import { PdfDownloadGate } from './pdf-download-gate.service'
import { IPdfDownloadGate } from './pdf-download-gate.service.interface'

@Module({
  imports: [SequelizeModule.forFeature([AdvertPublicationModel]), AwsModule],
  controllers: [],
  providers: [
    PdfService,
    { provide: IPdfDownloadGate, useClass: PdfDownloadGate },
  ],
  exports: [PdfService],
})
export class PdfProviderModule {}
