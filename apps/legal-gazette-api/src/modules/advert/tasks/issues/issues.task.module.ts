import { Module } from '@nestjs/common'
import { SequelizeModule } from '@nestjs/sequelize'

import { AdvertPublicationModel } from '#lg-api/models/advert-publication.model'
import { IssueModel } from '#lg-api/models/issues.model'
import { IssueSettingsModel } from '#lg-api/models/issues-settings.model'
import { PdfProviderModule } from '#lg-api/modules/advert/pdf/pdf.provider.module'

import { PgAdvisoryLockModule } from '../lock.module'
import { IssuesTaskService } from './issues.task'
import { IIssuesTask } from './issues.task.interface'

@Module({
  imports: [
    SequelizeModule.forFeature([
      IssueModel,
      IssueSettingsModel,
      AdvertPublicationModel,
    ]),
    PdfProviderModule,
    PgAdvisoryLockModule,
  ],
  providers: [
    {
      provide: IIssuesTask,
      useClass: IssuesTaskService,
    },
  ],
  exports: [IIssuesTask],
})
export class IssusesTaskModule {}
