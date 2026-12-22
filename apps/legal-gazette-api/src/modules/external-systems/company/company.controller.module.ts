import { Module } from '@nestjs/common'

import { CompanyController } from './company.controller'
import { CompanyProviderModule } from './company.provider.module'

import { AdvertProviderModule } from '#lg-api/modules/advert/advert.provider.module'

@Module({
  imports: [CompanyProviderModule, AdvertProviderModule],
  controllers: [CompanyController],
})
export class CompanyControllerModule {}
