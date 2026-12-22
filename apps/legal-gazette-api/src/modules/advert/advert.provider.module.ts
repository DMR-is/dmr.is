import { forwardRef, Module } from '@nestjs/common'
import { SequelizeModule } from '@nestjs/sequelize'

import { LGNationalRegistryProviderModule } from '../national-registry/national-registry.provider.module'
import { TypeCategoriesProviderModule } from '../type-categories/type-categories.provider.module'
import { PriceCalculatorProviderModule } from './calculator/price-calculator.provider.module'
import { PdfProviderModule } from './pdf/pdf.provider.module'
import { AdvertService } from './advert.service'
import { IAdvertService } from './advert.service.interface'

import { AdvertModel } from '#lg-api/models/advert.model'
import { AdvertPublicationModel } from '#lg-api/models/advert-publication.model'
import { ApplicationModel } from '#lg-api/models/application.model'
import { CaseModel } from '#lg-api/models/case.model'
import { UserModel } from '#lg-api/models/users.model'

@Module({
  imports: [
    LGNationalRegistryProviderModule,
    SequelizeModule.forFeature([
      UserModel,
      AdvertModel,
      AdvertPublicationModel,
      ApplicationModel,
      CaseModel,
    ]),

    PdfProviderModule,
    TypeCategoriesProviderModule,
    forwardRef(() => PriceCalculatorProviderModule),
  ],
  controllers: [],
  providers: [
    {
      provide: IAdvertService,
      useClass: AdvertService,
    },
  ],
  exports: [IAdvertService],
})
export class AdvertProviderModule {}
