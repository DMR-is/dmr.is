import { forwardRef, Module } from '@nestjs/common'
import { SequelizeModule } from '@nestjs/sequelize'

import { AdvertProviderModule } from '../advert/advert.provider.module'
import { RecallApplicationProviderModule } from './recall/recall-application.provider.module'
import { ApplicationService } from './application.service'
import { IApplicationService } from './application.service.interface'

import { ApplicationModel } from '#lg-api/models/application.model'
import { CaseModel } from '#lg-api/models/case.model'
import { CategoryModel } from '#lg-api/models/category.model'

@Module({
  imports: [
    forwardRef(() => AdvertProviderModule),
    RecallApplicationProviderModule,
    SequelizeModule.forFeature([CaseModel, ApplicationModel, CategoryModel]),
  ],
  controllers: [],
  providers: [
    {
      provide: IApplicationService,
      useClass: ApplicationService,
    },
  ],
  exports: [IApplicationService],
})
export class ApplicationProviderModule {}
