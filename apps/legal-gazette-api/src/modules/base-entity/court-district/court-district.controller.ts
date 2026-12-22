import { Controller, Get, UseGuards } from '@nestjs/common'
import { ApiBearerAuth } from '@nestjs/swagger'

import { TokenJwtAuthGuard } from '@dmr.is/shared-modules'

import { AdminAccess } from '#src/core/decorators/admin.decorator'
import { LGResponse } from '#src/core/decorators/lg-response.decorator'
import { AuthorizationGuard } from '#src/core/guards/authorization.guard'
import { ApplicationWebScopes } from '#src/core/guards/scope-guards/scopes.decorator'
import {
  CourtDistrictDto,
  CourtDistrictModel,
} from '#src/models/court-district.model'

import { BaseEntityController } from '../base-entity.controller'
import { GetCourtDistrictsDto } from '../dto/base-entity-query.dto'

// Access: Admin users OR application-web users
@Controller({
  path: 'court-districts',
  version: '1',
})
@ApiBearerAuth()
@UseGuards(TokenJwtAuthGuard, AuthorizationGuard)
@ApplicationWebScopes()
@AdminAccess()
export class CourtDistrictController extends BaseEntityController<
  typeof CourtDistrictModel,
  CourtDistrictDto
> {
  constructor() {
    super(CourtDistrictModel)
  }

  @Get()
  @LGResponse({ operationId: 'getCourtDistricts', type: GetCourtDistrictsDto })
  async findAll(): Promise<GetCourtDistrictsDto> {
    const courtDistricts = await super.findAll()

    return {
      courtDistricts: courtDistricts,
    }
  }
}
