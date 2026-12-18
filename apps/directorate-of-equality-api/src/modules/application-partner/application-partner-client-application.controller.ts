import { isCompanyKennitala } from 'kennitala'

import {
  BadGatewayException,
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  NotFoundException,
  Post,
  UseGuards,
} from '@nestjs/common'
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger'

import { IRskCompanyRegistryService } from '@dmr.is/clients-rsk-client'
import {
  CreatePartnerClientApplicationDto,
  GetPartnerClientApplicantApplicationsResponseDto,
  IPartnerClientApplicationService,
  PartnerClientApplicationApplicantDto,
  partnerClientMessages,
  toApplicantView,
} from '@dmr.is/doe-modules/partner-client'
import { type Logger, LOGGER_PROVIDER } from '@dmr.is/logging'
import { TokenJwtAuthGuard } from '@dmr.is/shared-modules'

import { CurrentPartnerApplicant } from '../../core/decorators/current-partner-applicant.decorator'
import { DoeResponse } from '../../core/decorators/doe-response.decorator'
import {
  PartnerApplicantContext,
  PartnerApplicantGuard,
} from '../../core/guards/partner-applicant/partner-applicant.guard'

const LOGGING_CONTEXT = 'ApplicationPartnerClientApplicationController'

/**
 * An organisation on island.is My Pages applying to become a partner client
 * (þjónustuaðili), and following its applications.
 *
 * Its own controller so neither `CompanyResourceGuard` nor
 * `PartnerClientResourceGuard` applies: an applicant is usually neither a
 * company in the register nor an approved provider yet. The organisation and
 * the person submitting come from the token, never the body.
 *
 * Responses use the applicant view, not the admin record: any representative
 * of the organisation may read them, so they carry no personal kennitala and
 * no internal identifiers.
 */
@Controller({
  path: 'application',
  version: '1',
})
@ApiTags('Application')
@ApiBearerAuth()
@UseGuards(TokenJwtAuthGuard, PartnerApplicantGuard)
export class ApplicationPartnerClientApplicationController {
  constructor(
    @Inject(LOGGER_PROVIDER) private readonly logger: Logger,
    @Inject(IPartnerClientApplicationService)
    private readonly applicationService: IPartnerClientApplicationService,
    @Inject(IRskCompanyRegistryService)
    private readonly rskCompanyRegistryService: IRskCompanyRegistryService,
  ) {}

  @Post('partner-client-applications')
  @HttpCode(HttpStatus.CREATED)
  @DoeResponse({
    operationId: 'submitApplicationPartnerClientApplication',
    status: HttpStatus.CREATED,
    type: PartnerClientApplicationApplicantDto,
    include409: true,
    // 502: the company registry could not be reached for the organisation's
    // name, when the login token carried none.
    errors: [400, 401, 403, 500, 502],
    description:
      'Applies for the signed-in organisation to become a partner client. The organisation is the one signed in; the request carries the payroll system name and, optionally, a contact email. When a contact email is given, the decision is emailed to it once the application is approved or rejected. Only a company (lögaðili) may apply: a personal kennitala answers `400`. `502` if the login carried no organisation name and the company registry could not be reached for it. Waits for a Jafnréttisstofa admin to approve or reject it. `409` if the organisation is already an approved provider or already has an application waiting.',
  })
  async submit(
    @CurrentPartnerApplicant() applicant: PartnerApplicantContext,
    @Body() input: CreatePartnerClientApplicationDto,
  ): Promise<PartnerClientApplicationApplicantDto> {
    const application = await this.applicationService.submit({
      nationalId: applicant.nationalId,
      name: await this.resolveOrganisationName(applicant),
      payrollSystemName: input.payrollSystemName,
      submittedByNationalId: applicant.submittedByNationalId,
      submittedByName: applicant.submittedByName,
      contactEmail: input.contactEmail,
    })

    return toApplicantView(application)
  }

  @Get('partner-client-applications')
  @DoeResponse({
    operationId: 'getApplicationPartnerClientApplications',
    type: GetPartnerClientApplicantApplicationsResponseDto,
    description:
      'The signed-in organisation’s own applications, newest first, with each decision and any rejection reason. Empty if it has never applied.',
  })
  async list(
    @CurrentPartnerApplicant() applicant: PartnerApplicantContext,
  ): Promise<GetPartnerClientApplicantApplicationsResponseDto> {
    const applications = await this.applicationService.listOwn(
      applicant.nationalId,
    )

    return { applications: applications.map(toApplicantView) }
  }

  /**
   * The organisation's name: from the login token when it carries one, else
   * from the RSK company registry for the token's own kennitala. An access
   * token need not carry `name` (it arrives with an id_token, when the client
   * sends one), and the registry is a trusted source for exactly this.
   *
   * Nothing from the request body. A kennitala the registry does not know is
   * not a company and is refused as such; a registry outage surfaces as one.
   */
  private async resolveOrganisationName(
    applicant: PartnerApplicantContext,
  ): Promise<string> {
    if (applicant.name.trim()) {
      return applicant.name
    }

    // The service refuses a personal kennitala too; checked here as well so a
    // person's kennitala is never sent to the company registry.
    if (!isCompanyKennitala(applicant.nationalId)) {
      throw new BadRequestException(partnerClientMessages.notACompany())
    }

    try {
      const entity =
        await this.rskCompanyRegistryService.getLegalEntityByNationalId(
          applicant.nationalId,
        )

      return entity.name
    } catch (error) {
      if (error instanceof NotFoundException) {
        throw new BadRequestException(partnerClientMessages.notACompany())
      }

      // The applicant gets a fixed message; the registry's own error is
      // kept for the server log.
      this.logger.warn('Company registry lookup failed for an applicant', {
        context: LOGGING_CONTEXT,
        error: error instanceof Error ? error.message : String(error),
      })

      throw new BadGatewayException(partnerClientMessages.registryUnavailable())
    }
  }
}
