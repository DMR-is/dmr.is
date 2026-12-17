import { Module } from '@nestjs/common'
import { SequelizeModule } from '@nestjs/sequelize'

import { DoeMailModule } from '../mail/doe-mail.module'
import { UserModel } from '../user/models/user.model'
import { PartnerClientModel } from './models/partner-client.model'
import { PartnerClientApplicationModel } from './models/partner-client-application.model'
import { PartnerClientCoreModule } from './partner-client.core.module'
import { PartnerClientApplicationService } from './partner-client-application.service'
import { IPartnerClientApplicationService } from './partner-client-application.service.interface'

/**
 * Applications to become a partner client. Its own module, apart from
 * `PartnerClientCoreModule`, because it mails the decision: the partner API
 * imports the core module and has no use for mail or AWS.
 */
@Module({
  imports: [
    SequelizeModule.forFeature([
      PartnerClientApplicationModel,
      PartnerClientModel,
      UserModel,
    ]),
    PartnerClientCoreModule,
    DoeMailModule,
  ],
  providers: [
    {
      provide: IPartnerClientApplicationService,
      useClass: PartnerClientApplicationService,
    },
  ],
  exports: [IPartnerClientApplicationService],
})
export class PartnerClientApplicationCoreModule {}
