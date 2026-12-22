import {
  Body,
  Controller,
  Inject,
  Param,
  Patch,
  UseGuards,
} from '@nestjs/common'
import { ApiBearerAuth } from '@nestjs/swagger'

import { UUIDValidationPipe } from '@dmr.is/pipelines'
import { TokenJwtAuthGuard } from '@dmr.is/shared-modules'

import { UpdateSettlementDto } from './dto/settlement.dto'
import { ISettlementService } from './settlement.service.interface'

import { AdminAccess } from '#lg-api/core/decorators/admin.decorator'
import { LGResponse } from '#lg-api/core/decorators/lg-response.decorator'
import { AuthorizationGuard } from '#lg-api/core/guards/authorization.guard'

@Controller({
  path: 'settlements',
  version: '1',
})
@ApiBearerAuth()
@UseGuards(TokenJwtAuthGuard, AuthorizationGuard)
@AdminAccess()
export class SettlementController {
  constructor(
    @Inject(ISettlementService)
    private readonly settlementService: ISettlementService,
  ) {}
  @Patch(':id')
  @LGResponse({ operationId: 'updateSettlement' })
  async updateSettlement(
    @Param('id', new UUIDValidationPipe()) id: string,
    @Body() body: UpdateSettlementDto,
  ) {
    return this.settlementService.updateSettlement(id, body)
  }
}
