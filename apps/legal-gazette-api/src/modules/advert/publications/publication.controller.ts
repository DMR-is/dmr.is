import {
  Body,
  Controller,
  Delete,
  Get,
  Inject,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common'
import { ApiBearerAuth, ApiParam } from '@nestjs/swagger'

import { CurrentUser } from '@dmr.is/decorators'
import { type DMRUser } from '@dmr.is/island-auth-nest/dmrUser'
import { EnumValidationPipe, UUIDValidationPipe } from '@dmr.is/pipelines'
import { TokenJwtAuthGuard } from '@dmr.is/shared-modules/guards/auth'

import { AdminAccess } from '#src/core/decorators/admin.decorator'
import { LGResponse } from '#src/core/decorators/lg-response.decorator'
import { AdvertVersionEnum } from '#src/core/enums/advert-version.enum'
import { CanEditGuard } from '#src/core/guards/advert-guards/can-edit.guard'
import { CanEditOrPublishGuard } from '#src/core/guards/advert-guards/can-edit-or-publish.guard'
import { AuthorizationGuard } from '#src/core/guards/authorization.guard'
import {
  PublicOrApplicationWebScopes,
  PublicWebScopes,
} from '#src/core/guards/scope-guards/scopes.decorator'

import {
  AdvertPublicationDetailedDto,
  GetCombinedHTMLDto,
  GetPublicationsDto,
  GetPublicationsQueryDto,
  GetRelatedPublicationsDto,
  UpdateAdvertPublicationDto,
} from './dto/publication.dto'
import { IPublicationService } from './publication.service.interface'
import { PublicationSearchTrackingService } from './publication-search-tracking.service'

@ApiBearerAuth()
@UseGuards(TokenJwtAuthGuard, AuthorizationGuard)
@Controller({
  path: '/publications',
  version: '1',
})
export class AdvertPublicationController {
  constructor(
    @Inject(IPublicationService)
    readonly advertPublicationService: IPublicationService,
    private readonly publicationSearchTrackingService: PublicationSearchTrackingService,
  ) {}

  @Get()
  @LGResponse({
    operationId: 'getPublications',
    type: GetPublicationsDto,
  })
  @PublicWebScopes()
  async getPublishedPublications(
    @Query() query: GetPublicationsQueryDto,
  ): Promise<GetPublicationsDto> {
    const startedAt = Date.now()
    const response = await this.advertPublicationService.getPublications(query)

    void this.publicationSearchTrackingService.track(query, {
      page: response.paging.page,
      pageSize: response.paging.pageSize,
      pageResultCount: response.publications.length,
      totalResultCount: response.paging.totalItems,
      durationMs: Date.now() - startedAt,
    })

    return response
  }

  @PublicWebScopes()
  @Get('/get-combined-html')
  @LGResponse({
    operationId: 'getCombinedHTML',
    type: GetCombinedHTMLDto,
  })
  async getCombinedHTML(
    @Query() query: GetPublicationsQueryDto,
  ): Promise<GetCombinedHTMLDto> {
    return this.advertPublicationService.getPublicationsCombinedHTML(query)
  }

  @Get('/:publicationId')
  @LGResponse({
    operationId: 'getAdvertPublication',
    type: AdvertPublicationDetailedDto,
  })
  @AdminAccess()
  @PublicOrApplicationWebScopes()
  async getPublicationById(
    @Param('publicationId', new UUIDValidationPipe()) publicationId: string,
    @CurrentUser() user: DMRUser,
  ): Promise<AdvertPublicationDetailedDto> {
    return this.advertPublicationService.getPublicationById(publicationId, user)
  }

  @Get('/:publicationNumber/:version')
  @LGResponse({
    operationId: 'getPublicationByNumberAndVersion',
    type: AdvertPublicationDetailedDto,
  })
  @ApiParam({
    name: 'version',
    enum: AdvertVersionEnum,
    enumName: 'AdvertVersionEnum',
  })
  @PublicWebScopes()
  async getPublicationByNumberAndVersion(
    @Param('publicationNumber') publicationNumber: string,
    @Param('version', new EnumValidationPipe(AdvertVersionEnum))
    version: AdvertVersionEnum,
  ): Promise<AdvertPublicationDetailedDto> {
    return this.advertPublicationService.getPublicationByNumberAndVersion(
      publicationNumber,
      version,
    )
  }

  @Get('/related/:publicationNumber/:version')
  @LGResponse({
    operationId: 'getRelatedPublications',
    type: GetRelatedPublicationsDto,
  })
  @PublicWebScopes()
  @ApiParam({
    name: 'version',
    enum: AdvertVersionEnum,
    enumName: 'AdvertVersionEnum',
  })
  async getRelatedPublications(
    @Param('publicationNumber') publicationNumber: string,
    @Param('version', new EnumValidationPipe(AdvertVersionEnum))
    version: AdvertVersionEnum,
  ): Promise<GetRelatedPublicationsDto> {
    return this.advertPublicationService.getRelatedPublications(
      publicationNumber,
      version,
    )
  }

  @Post('create/:advertId')
  @LGResponse({ operationId: 'createPublication' })
  @AdminAccess()
  @UseGuards(CanEditGuard)
  async createAdvertPublication(
    @Param('advertId', new UUIDValidationPipe()) advertId: string,
  ): Promise<void> {
    await this.advertPublicationService.createPublication(advertId)
  }

  @Patch('/:publicationId')
  @LGResponse({ operationId: 'updatePublication' })
  @AdminAccess()
  @UseGuards(CanEditOrPublishGuard)
  async updatePublication(
    @Param('publicationId', new UUIDValidationPipe()) publicationId: string,
    @Body() body: UpdateAdvertPublicationDto,
  ): Promise<void> {
    await this.advertPublicationService.updatePublication(publicationId, body)
  }

  @Delete('/:publicationId')
  @LGResponse({ operationId: 'deletePublication' })
  @AdminAccess()
  @UseGuards(CanEditOrPublishGuard)
  async deletePublication(
    @Param('publicationId', new UUIDValidationPipe()) publicationId: string,
  ): Promise<void> {
    await this.advertPublicationService.deletePublication(publicationId)
  }
}
