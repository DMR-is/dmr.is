import { Module } from '@nestjs/common'
import { SequelizeModule } from '@nestjs/sequelize'

import { AwsModule } from '@dmr.is/shared-modules'

import { CompanyCoreModule } from '../company/company.core.module'
import { CompanyEventCoreModule } from '../company-event/company-event.core.module'
import { ImportUploadCoreModule } from '../import-upload/import-upload.core.module'
import { DoeMailModule } from '../mail/doe-mail.module'
import { MailboxDeliveryCoreModule } from '../mailbox-delivery/mailbox-delivery.core.module'
import { PdfRenderCoreModule } from '../pdf-render/pdf-render.core.module'
import { CompanyEmailModel } from './models/company-email.model'
import { CompanyEmailAttachmentModel } from './models/company-email-attachment.model'
import { CompanyEmailRecipientModel } from './models/company-email-recipient.model'
import { CompanyEmailService } from './company-email.service'
import { ICompanyEmailService } from './company-email.service.interface'

/**
 * Sends admin-authored mail to companies.
 *
 * Depends on `CompanyCoreModule` rather than reaching into the company tables
 * itself: recipient resolution has to run the identical query the company list
 * runs, which lives behind `ICompanyService`. The dependency is one-way.
 *
 * `AwsModule` is for the attachment archive only — sending goes through
 * `IDoeMailService`, so a custom message leaves from the same sender identity as
 * every other mail this system issues.
 */
@Module({
  imports: [
    SequelizeModule.forFeature([
      CompanyEmailModel,
      CompanyEmailRecipientModel,
      CompanyEmailAttachmentModel,
    ]),
    CompanyCoreModule,
    CompanyEventCoreModule,
    DoeMailModule,
    ImportUploadCoreModule,
    AwsModule,
    MailboxDeliveryCoreModule,
    PdfRenderCoreModule,
  ],
  providers: [
    {
      provide: ICompanyEmailService,
      useClass: CompanyEmailService,
    },
  ],
  exports: [ICompanyEmailService],
})
export class CompanyEmailCoreModule {}
