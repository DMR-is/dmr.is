import { Controller, Get, UseGuards } from '@nestjs/common'
import { InjectModel } from '@nestjs/sequelize'
import { ApiBearerAuth } from '@nestjs/swagger'

import { TokenJwtAuthGuard } from '@dmr.is/shared-modules'

import { AdminAccess } from '#src/core/decorators/admin.decorator'
import { LGResponse } from '#src/core/decorators/lg-response.decorator'
import { AuthorizationGuard } from '#src/core/guards/authorization.guard'
import { StatusModel } from '#src/models/status.model'

import { GetStatusesDto } from '../dto/base-entity-query.dto'

@Controller({
  path: 'statuses',
  version: '1',
})
@ApiBearerAuth()
@UseGuards(TokenJwtAuthGuard, AuthorizationGuard)
@AdminAccess()
export class StatusController {
  constructor(
    @InjectModel(StatusModel) private readonly statusModel: typeof StatusModel,
  ) {}

  @Get('/')
  @LGResponse({ operationId: 'getStatuses', type: GetStatusesDto })
  async findAll(): Promise<GetStatusesDto> {
    const statuses = await this.statusModel.findAll()

    return {
      statuses: statuses.map((status) => status.fromModel()),
    }
  }
}
