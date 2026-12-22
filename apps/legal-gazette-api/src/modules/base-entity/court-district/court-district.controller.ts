import { Controller, Get, UseGuards } from '@nestjs/common'
import { ApiBearerAuth } from '@nestjs/swagger'

import { TokenJwtAuthGuard } from '@dmr.is/shared-modules'

import { BaseEntityController } from '../base-entity.controller'
import { GetCourtDistrictsDto } from '../dto/base-entity-query.dto'

import { AdminAccess } from '#lg-api/core/decorators/admin.decorator'
import { LGResponse } from '#lg-api/core/decorators/lg-response.decorator'
import { AuthorizationGuard } from '#lg-api/core/guards/authorization.guard'
import { ApplicationWebScopes } from '#lg-api/core/guards/scope-guards/scopes.decorator'
import {
  CourtDistrictDto,
  CourtDistrictModel,
} from '#lg-api/models/court-district.model'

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
