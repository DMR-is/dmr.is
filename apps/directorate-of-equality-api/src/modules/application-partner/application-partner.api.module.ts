import { Module } from '@nestjs/common'

import { RskCompanyRegistryModule } from '@dmr.is/clients-rsk-client'
import { ApiKeyCoreModule } from '@dmr.is/doe-modules/api-key'
import { CompanyCoreModule } from '@dmr.is/doe-modules/company'
import {
  PartnerClientApplicationCoreModule,
  PartnerClientCoreModule,
} from '@dmr.is/doe-modules/partner-client'

import { CompanyResourceGuard } from '../../core/guards/company-resource/company-resource.guard'
import { PartnerApplicantGuard } from '../../core/guards/partner-applicant/partner-applicant.guard'
import { PartnerClientResourceGuard } from '../../core/guards/partner-client-resource/partner-client-resource.guard'
import { ApplicationApiKeyController } from './application-api-key.controller'
import { ApplicationPartnerController } from './application-partner.controller'
import { ApplicationPartnerClientController } from './application-partner-client.controller'
import { ApplicationPartnerClientApplicationController } from './application-partner-client-application.controller'

/**
 * The self-service web's routes: consent, a provider's own keys, a company's
 * own keys, and an organisation's applications to become a provider.
 *
 * `CompanyCoreModule` is required: `CompanyResourceGuard` injects
 * `ICompanyService`. Mirrors `ApplicationApiModule`.
 */
@Module({
  imports: [
    PartnerClientCoreModule,
    PartnerClientApplicationCoreModule,
    CompanyCoreModule,
    ApiKeyCoreModule,
    // The organisation's name when the login token carries none.
    RskCompanyRegistryModule,
  ],
  controllers: [
    ApplicationApiKeyController,
    ApplicationPartnerController,
    ApplicationPartnerClientController,
    ApplicationPartnerClientApplicationController,
  ],
  providers: [
    CompanyResourceGuard,
    PartnerClientResourceGuard,
    PartnerApplicantGuard,
  ],
})
export class ApplicationPartnerApiModule {}
