import { Module } from '@nestjs/common'
import { SequelizeModule } from '@nestjs/sequelize'

import { AdvertPublicationModel } from '#src/models/advert-publication.model'
import { IssueModel } from '#src/models/issues.model'
import { IssueSettingsModel } from '#src/models/issues-settings.model'
import { PdfProviderModule } from '#src/modules/advert/pdf/pdf.provider.module'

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
