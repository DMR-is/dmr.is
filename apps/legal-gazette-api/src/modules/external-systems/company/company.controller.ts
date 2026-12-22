import {
  Body,
  Controller,
  Get,
  Inject,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common'
import { ApiBearerAuth } from '@nestjs/swagger'
import { ThrottlerGuard } from '@nestjs/throttler'

import { TokenJwtAuthGuard } from '@dmr.is/shared-modules'

import { LGResponse } from '#lg-api/core/decorators/lg-response.decorator'
import { MachineClientGuard } from '#lg-api/core/guards/machine-client.guard'
import { IAdvertService } from '#lg-api/modules/advert/advert.service.interface'
import { GetExternalAdvertsDto } from '#lg-api/modules/advert/dto/advert.dto'

import {
  CreateAdditionalAnnouncementsDto,
  RegisterCompanyFirmaskraDto,
  RegisterCompanyHlutafelagDto,
} from '../dto/external-systems.dto'
import { ICompanyService } from './company.service.interface'

@Controller({
  path: 'companies',
  version: '1',
})
@ApiBearerAuth()
@UseGuards(TokenJwtAuthGuard, MachineClientGuard, ThrottlerGuard)
// We can set different throttling limits for different endpoints if needed
// Example: 5000 requests per hour
// @Throttle({ default: { limit: 5000, ttl: 3600000 } })
export class CompanyController {
  constructor(
    @Inject(ICompanyService) private readonly companyService: ICompanyService,
    @Inject(IAdvertService)
    private readonly advertService: IAdvertService,
  ) {}

  @Post('hlutafelag')
  @LGResponse({
    operationId: 'registerHlutafelag',
    description: 'Register a new company (Hlutafélag nýskráning)',
    status: 201,
  })
  async registerCompany(@Body() body: RegisterCompanyHlutafelagDto) {
    return this.companyService.registerCompanyHlutafelag(body)
  }

  @Post('firmaskra')
  @LGResponse({
    operationId: 'registerFirmaskra',
    description: 'Register a new company from (Firmaskrá - Fyrirtækjaskrá)',
    status: 201,
  })
  async registerCompanyFromFirmaskra(
    @Body() body: RegisterCompanyFirmaskraDto,
  ) {
    return this.companyService.registerCompanyFirmaskra(body)
  }

  @Post('aukatilkynningar')
  @LGResponse({ operationId: 'createAdditionalAnnouncements', status: 201 })
  async createAdditionalAnnouncements(
    @Body() body: CreateAdditionalAnnouncementsDto,
  ) {
    return this.companyService.createAdditionalAnnouncements(body)
  }

  @Get('advertsByExternalId/:id')
  @LGResponse({
    operationId: 'getAdvertsByExternalId',
    type: GetExternalAdvertsDto,
  })
  getAdvertByExternalId(@Param('id') externalId: string) {
    return this.advertService.getAdvertsByExternalId(externalId)
  }
}
