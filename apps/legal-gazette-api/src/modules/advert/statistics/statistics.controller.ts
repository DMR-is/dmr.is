import { Controller, Get, Inject, UseGuards } from '@nestjs/common'
import { ApiBearerAuth } from '@nestjs/swagger'

import { TokenJwtAuthGuard } from '@dmr.is/shared-modules'

import {
  GetAdvertsInProgressStatsDto,
  GetAdvertsToBePublishedStatsDto,
  GetCountByStatusesDto,
} from './dto/statistics.dto'
import { IStatisticsService } from './statistics.service.interface'

import { AdminAccess } from '#lg-api/core/decorators/admin.decorator'
import { LGResponse } from '#lg-api/core/decorators/lg-response.decorator'
import { AuthorizationGuard } from '#lg-api/core/guards/authorization.guard'

@Controller({
  path: 'statistics',
  version: '1',
})
@ApiBearerAuth()
@UseGuards(TokenJwtAuthGuard, AuthorizationGuard)
@AdminAccess()
export class StatisticsController {
  constructor(
    @Inject(IStatisticsService)
    private readonly statisticsService: IStatisticsService,
  ) {}

  @Get()
  @LGResponse({
    operationId: 'getCountByStatuses',
    type: GetCountByStatusesDto,
  })
  getCountByStatuses(): Promise<GetCountByStatusesDto> {
    return this.statisticsService.getCountByStatuses()
  }

  @Get('in-progress')
  @LGResponse({
    operationId: 'getAdvertsInProgressStats',
    type: GetAdvertsInProgressStatsDto,
  })
  getAdvertsInProgressStats() {
    return this.statisticsService.getAdvertsInProgressStats()
  }

  @Get('to-be-published')
  @LGResponse({
    operationId: 'getAdvertsToBePublishedStats',
    type: GetAdvertsToBePublishedStatsDto,
  })
  getAdvertsToBePublishedStats() {
    return this.statisticsService.getAdvertsToBePublishedStats()
  }
}
