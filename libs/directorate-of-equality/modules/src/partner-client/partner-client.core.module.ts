import { Module } from '@nestjs/common'
import { SequelizeModule } from '@nestjs/sequelize'

import { CompanyModel } from '../company/models/company.model'
import { CompanyEventCoreModule } from '../company-event/company-event.core.module'
import { DoeMailModule } from '../mail/doe-mail.module'
import { UserModel } from '../user/models/user.model'
import { PartnerClientModel } from './models/partner-client.model'
import { PartnerClientApplicationModel } from './models/partner-client-application.model'
import { PartnerClientKeyModel } from './models/partner-client-key.model'
import { PartnerDelegationModel } from './models/partner-delegation.model'
import { PartnerClientService } from './partner-client.service'
import { IPartnerClientService } from './partner-client.service.interface'
import { PartnerClientApplicationService } from './partner-client-application.service'
import { IPartnerClientApplicationService } from './partner-client-application.service.interface'
import { PartnerDelegationService } from './partner-delegation.service'
import { IPartnerDelegationService } from './partner-delegation.service.interface'

@Module({
  imports: [
    SequelizeModule.forFeature([
      PartnerClientModel,
      PartnerClientKeyModel,
      PartnerClientApplicationModel,
      PartnerDelegationModel,
      CompanyModel,
      UserModel,
    ]),
    CompanyEventCoreModule,
    // The application service emails the applicant its decision.
    DoeMailModule,
  ],
  providers: [
    {
      provide: IPartnerClientService,
      useClass: PartnerClientService,
    },
    {
      provide: IPartnerDelegationService,
      useClass: PartnerDelegationService,
    },
    {
      provide: IPartnerClientApplicationService,
      useClass: PartnerClientApplicationService,
    },
  ],
  exports: [
    IPartnerClientService,
    IPartnerDelegationService,
    IPartnerClientApplicationService,
  ],
})
export class PartnerClientCoreModule {}
