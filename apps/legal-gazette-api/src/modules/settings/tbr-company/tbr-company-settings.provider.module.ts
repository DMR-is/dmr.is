import { Module } from '@nestjs/common'
import { SequelizeModule } from '@nestjs/sequelize'

import { TBRCompanySettingsService } from './tbr-company-settings.service'
import { ITBRCompanySettingsService } from './tbr-company-settings.service.interface'

import { TBRCompanySettingsModel } from '#lg-api/models/tbr-company-settings.model'

@Module({
  imports: [SequelizeModule.forFeature([TBRCompanySettingsModel])],
  providers: [
    {
      provide: ITBRCompanySettingsService,
      useClass: TBRCompanySettingsService,
    },
  ],
  exports: [ITBRCompanySettingsService],
})
export class TBRCompanySettingsProviderModule {}
