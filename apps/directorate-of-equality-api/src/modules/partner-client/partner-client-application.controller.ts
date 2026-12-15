import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from '@nestjs/common'
import { ApiBearerAuth, ApiParam, ApiTags } from '@nestjs/swagger'

import {
  GetPartnerClientApplicationsResponseDto,
  IPartnerClientApplicationService,
  PartnerClientApplicationDto,
  RejectPartnerClientApplicationDto,
} from '@dmr.is/doe-modules/partner-client'
import { UserModel } from '@dmr.is/doe-modules/user'
import { TokenJwtAuthGuard } from '@dmr.is/shared-modules'

import { CurrentAdminUser } from '../../core/decorators/current-admin-user.decorator'
import { DoeResponse } from '../../core/decorators/doe-response.decorator'
import { AdminGuard } from '../../core/guards/admin/admin.guard'
import { RequireAdminRoleGuard } from '../../core/guards/admin-role/require-admin-role.guard'

/**
 * Reviewer-facing review of applications to become a partner client.
 *
 * Deciding requires the ADMIN role, as approving a firm directly does: an
 * approval creates the firm. Reading does not, following
 * `PartnerClientController`.
 */
@Controller({
  path: 'partner-client-applications',
  version: '1',
})
@ApiTags('Partner clients')
@ApiBearerAuth()
@UseGuards(TokenJwtAuthGuard, AdminGuard)
export class PartnerClientApplicationController {
  constructor(
    @Inject(IPartnerClientApplicationService)
    private readonly applicationService: IPartnerClientApplicationService,
  ) {}

  @Get()
  @DoeResponse({
    operationId: 'getPartnerClientApplications',
    type: GetPartnerClientApplicationsResponseDto,
    description:
      'Every application, newest first. Decided ones are included, with who decided and why, so the list doubles as the audit view.',
  })
  async getPartnerClientApplications(): Promise<GetPartnerClientApplicationsResponseDto> {
    return { applications: await this.applicationService.list() }
  }

  @Post(':id/approve')
  @UseGuards(RequireAdminRoleGuard)
  @HttpCode(HttpStatus.OK)
  @ApiParam({ name: 'id', type: String, format: 'uuid' })
  @DoeResponse({
    operationId: 'approvePartnerClientApplication',
    type: PartnerClientApplicationDto,
    include404: true,
    include409: true,
    description:
      'Approves an application and creates the partner client from it, for every scope. Requires the ADMIN role. `409` if it has already been decided, or the organisation is meanwhile an active partner client.',
  })
  approvePartnerClientApplication(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentAdminUser() adminUser: UserModel,
  ): Promise<PartnerClientApplicationDto> {
    return this.applicationService.approve({ id, actorUserId: adminUser.id })
  }

  @Post(':id/reject')
  @UseGuards(RequireAdminRoleGuard)
  @HttpCode(HttpStatus.OK)
  @ApiParam({ name: 'id', type: String, format: 'uuid' })
  @DoeResponse({
    operationId: 'rejectPartnerClientApplication',
    type: PartnerClientApplicationDto,
    include404: true,
    include409: true,
    description:
      'Rejects an application, with an optional reason shown to the applicant. Requires the ADMIN role. `409` if it has already been decided. The organisation may apply again.',
  })
  rejectPartnerClientApplication(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentAdminUser() adminUser: UserModel,
    @Body() input: RejectPartnerClientApplicationDto,
  ): Promise<PartnerClientApplicationDto> {
    return this.applicationService.reject({
      id,
      actorUserId: adminUser.id,
      reason: input.reason,
    })
  }
}
