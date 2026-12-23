import { Module } from '@nestjs/common'
import { SequelizeModule } from '@nestjs/sequelize'

import { AdvertModel } from '#src/models/advert.model'
import { ApplicationModel } from '#src/models/application.model'
import { CaseModel } from '#src/models/case.model'

import { AdvertController } from './controllers/advert.controller'
import { AdvertCreateController } from './controllers/advert-create.controller'
import { AdvertPdfController } from './controllers/advert-pdf.controller'
import { AdvertUpdateController } from './controllers/advert-update.controller'
import { PdfProviderModule } from './pdf/pdf.provider.module'
import { PublicationProviderModule } from './publications/publication.provider.module'
import { AdvertProviderModule } from './advert.provider.module'

@Module({
  imports: [
    SequelizeModule.forFeature([ApplicationModel, AdvertModel, CaseModel]),
    AdvertProviderModule,
    PublicationProviderModule,
    PdfProviderModule,
  ],
  controllers: [
    AdvertUpdateController,
    AdvertPdfController,
    AdvertController,
    AdvertCreateController,
  ],
  providers: [],
  exports: [],
})
export class AdvertControllerModule {}
