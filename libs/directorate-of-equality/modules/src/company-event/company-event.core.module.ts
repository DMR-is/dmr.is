import { Module } from '@nestjs/common'
import { SequelizeModule } from '@nestjs/sequelize'

import { CompanyModel } from '../company/models/company.model'
import { CompanyEventModel } from '../company/models/company-event.model'
import { CompanyReportModel } from '../company/models/company-report.model'
import { ReportModel } from '../report/models/report.model'
import { CompanyEventService } from './company-event.service'
import { ICompanyEventService } from './company-event.service.interface'

@Module({
  imports: [
    SequelizeModule.forFeature([
      CompanyEventModel,
      CompanyReportModel,
      CompanyModel,
      ReportModel,
    ]),
  ],
  providers: [
    {
      provide: ICompanyEventService,
      useClass: CompanyEventService,
    },
  ],
  exports: [ICompanyEventService],
})
export class CompanyEventCoreModule {}
