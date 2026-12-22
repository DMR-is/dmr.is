import {
  Body,
  Controller,
  Inject,
  Param,
  Post,
  UseGuards,
} from '@nestjs/common'
import { ApiBearerAuth } from '@nestjs/swagger'

import { CurrentUser } from '@dmr.is/decorators'
import { type DMRUser } from '@dmr.is/island-auth-nest/dmrUser'
import { UUIDValidationPipe } from '@dmr.is/pipelines'
import { TokenJwtAuthGuard } from '@dmr.is/shared-modules'

import { AdvertPublishBulkDto } from './dto/advert-publish.dto'
import { IAdvertPublishService } from './advert-publish.service.interface'

import { AdminAccess } from '#lg-api/core/decorators/admin.decorator'
import { LGResponse } from '#lg-api/core/decorators/lg-response.decorator'
import { CanPublishGuard } from '#lg-api/core/guards/advert-guards/can-publish.guard'
import { CanPublishBulkGuard } from '#lg-api/core/guards/advert-guards/can-publish-bulk.guard'
import { AuthorizationGuard } from '#lg-api/core/guards/authorization.guard'

@Controller({
  path: 'advert-publications',
  version: '1',
})
@ApiBearerAuth()
@UseGuards(TokenJwtAuthGuard, AuthorizationGuard)
@AdminAccess()
export class AdvertPublishController {
  constructor(
    @Inject(IAdvertPublishService)
    private readonly advertPublishService: IAdvertPublishService,
  ) {}

  @Post('/publish-next')
  @UseGuards(CanPublishBulkGuard)
  @LGResponse({ operationId: 'publishNextBulk' })
  async publishNextBulk(
    @Body() body: AdvertPublishBulkDto,
    @CurrentUser() user: DMRUser,
  ): Promise<void> {
    return this.advertPublishService.publishNextPublications(
      body.advertIds,
      user,
    )
  }

  @Post('/publish-next/:advertId')
  @UseGuards(CanPublishGuard)
  @LGResponse({ operationId: 'publishNext' })
  async publishNext(
    @Param('advertId', new UUIDValidationPipe()) advertId: string,
    @CurrentUser() user: DMRUser,
  ) {
    return this.advertPublishService.publishNextPublication(advertId, user)
  }
}
