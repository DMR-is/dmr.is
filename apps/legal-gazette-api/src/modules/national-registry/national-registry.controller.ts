import { Controller, Get, Inject, Param, UseGuards } from '@nestjs/common'
import { ApiBearerAuth } from '@nestjs/swagger'
import { Throttle } from '@nestjs/throttler'

import { NationalIdValidationPipe } from '@dmr.is/pipelines'
import { TokenJwtAuthGuard } from '@dmr.is/shared-modules'

import { AdminAccess } from '#src/core/decorators/admin.decorator'
import { LGResponse } from '#src/core/decorators/lg-response.decorator'
import { ApplicantThrottlerGuard } from '#src/core/guards/applicant-throttler.guard'
import { AuthorizationGuard } from '#src/core/guards/authorization.guard'
import { ApplicationWebScopes } from '#src/core/guards/scope-guards/scopes.decorator'

import {
  GetLGNationalRegistryEntityDto,
  LGNationalRegistryEntityDto,
} from './dto/national-registry.dto'
import { ILGNationalRegistryService } from './national-registry.service.interface'

@Controller({
  path: 'national-registry',
  version: '1',
})
@ApiBearerAuth()
@UseGuards(TokenJwtAuthGuard, AuthorizationGuard, ApplicantThrottlerGuard)
@AdminAccess()
@ApplicationWebScopes()
export class LGNationalRegistryController {
  constructor(
    @Inject(ILGNationalRegistryService)
    private nationalRegistryService: ILGNationalRegistryService,
  ) {}

  @Get('/entity/:nationalId')
  @Throttle({ default: { limit: 60, ttl: 3600000 } }) // 60 lookups per hour
  @LGResponse({
    operationId: 'getEntityByNationalId',
    type: GetLGNationalRegistryEntityDto,
  })
  async getEntityByNationalId(
    @Param('nationalId', new NationalIdValidationPipe()) nationalId: string,
  ): Promise<GetLGNationalRegistryEntityDto> {
    const { entity } =
      await this.nationalRegistryService.getEntityByNationalId(nationalId)

    return {
      entity: entity && LGNationalRegistryEntityDto.fromEntity(entity),
    }
  }
}
