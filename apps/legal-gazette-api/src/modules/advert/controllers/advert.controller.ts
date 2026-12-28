import {
  Controller,
  Get,
  Inject,
  Param,
  Query,
  UseGuards,
} from '@nestjs/common'
import { ApiBearerAuth } from '@nestjs/swagger'

import { CurrentUser } from '@dmr.is/decorators'
import { type DMRUser } from '@dmr.is/island-auth-nest/dmrUser'
import { UUIDValidationPipe } from '@dmr.is/pipelines'
import { TokenJwtAuthGuard } from '@dmr.is/shared-modules'

import { AdminAccess } from '#src/core/decorators/admin.decorator'
import { LGResponse } from '#src/core/decorators/lg-response.decorator'
import { AuthorizationGuard } from '#src/core/guards/authorization.guard'
import { OwnershipGuard } from '#src/core/guards/ownership.guard'
import { ApplicationWebScopes } from '#src/core/guards/scope-guards/scopes.decorator'
import { AdvertDetailedDto } from '#src/models/advert.dto'
import { LimitedPagingQuery } from '#src/modules/shared/dto/limited-paging.query'

import { IAdvertService } from '../advert.service.interface'
import {
  GetAdvertsDto,
  GetAdvertsQueryDto,
  GetAdvertsStatusCounterDto,
  GetMyAdvertsDto,
} from '../dto/advert.dto'

@Controller({
  path: 'adverts',
  version: '1',
})
@ApiBearerAuth()
@UseGuards(TokenJwtAuthGuard, AuthorizationGuard)
@AdminAccess()
export class AdvertController {
  constructor(
    @Inject(IAdvertService)
    private readonly advertService: IAdvertService,
  ) {}

  @Get('count')
  @LGResponse({
    operationId: 'getAdvertsCount',
    type: GetAdvertsStatusCounterDto,
  })
  getAdvertsCount(@Query() query: GetAdvertsQueryDto) {
    return this.advertService.getAdvertsCount(query)
  }

  @Get()
  @LGResponse({ operationId: 'getAdverts', type: GetAdvertsDto })
  getAdverts(@Query() query: GetAdvertsQueryDto) {
    return this.advertService.getAdverts(query)
  }

  @ApplicationWebScopes()
  @Get('getMyLegacyAdverts')
  @LGResponse({ operationId: 'getMyLegacyAdverts', type: GetMyAdvertsDto })
  getMyLegacyAdverts(
    @Query() query: LimitedPagingQuery,
    @CurrentUser() user: DMRUser,
  ) {
    return this.advertService.getMyLegacyAdverts(query, user)
  }
  @UseGuards(OwnershipGuard)
  @Get(':advertId')
  @LGResponse({ operationId: 'getAdvertById', type: AdvertDetailedDto })
  getAdvertById(
    @Param('advertId', new UUIDValidationPipe()) advertId: string,
    @CurrentUser() user: DMRUser,
  ) {
    return this.advertService.getAdvertById(advertId, user)
  }

  @ApplicationWebScopes()
  @UseGuards(OwnershipGuard)
  @Get('byCaseId/:caseId')
  @LGResponse({ operationId: 'getAdvertsByCaseId', type: GetAdvertsDto })
  getAdvertByCaseId(@Param('caseId', new UUIDValidationPipe()) caseId: string) {
    return this.advertService.getAdvertsByCaseId(caseId)
  }
}
