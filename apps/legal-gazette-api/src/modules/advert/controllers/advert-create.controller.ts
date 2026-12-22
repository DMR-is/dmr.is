import { Body, Controller, Inject, Post, UseGuards } from '@nestjs/common'
import { ApiBearerAuth } from '@nestjs/swagger'

import { CurrentUser } from '@dmr.is/decorators'
import { type DMRUser } from '@dmr.is/island-auth-nest/dmrUser'
import { TokenJwtAuthGuard } from '@dmr.is/shared-modules'

import { AdminAccess } from '#lg-api/core/decorators/admin.decorator'
import { LGResponse } from '#lg-api/core/decorators/lg-response.decorator'
import { AuthorizationGuard } from '#lg-api/core/guards/authorization.guard'

import { IAdvertService } from '../advert.service.interface'
import {
  CreateCommonAdvertAndApplicationDto,
  CreateRecallBankruptcyAdvertAndApplicationDto,
  CreateRecallDeceasedAdvertAndApplicationDto,
} from '../dto/advert-application.dto'

@Controller({
  path: 'adverts/create',
  version: '1',
})
@ApiBearerAuth()
@UseGuards(TokenJwtAuthGuard, AuthorizationGuard)
@AdminAccess()
export class AdvertCreateController {
  constructor(
    @Inject(IAdvertService) private readonly advertService: IAdvertService,
  ) {}

  @Post('/template/common')
  @LGResponse({ operationId: 'createAdvertAndCommonApplication' })
  createAdvertAndCommonApplication(
    @Body() body: CreateCommonAdvertAndApplicationDto,
    @CurrentUser() user: DMRUser,
  ): Promise<void> {
    return this.advertService.createAdvertAndCommonApplication(body, user)
  }

  @Post('/template/recall-bankruptcy')
  @LGResponse({ operationId: 'createAdvertAndRecallBankruptcyApplication' })
  createAdvertAndRecallBankruptcyApplication(
    @Body() body: CreateRecallBankruptcyAdvertAndApplicationDto,
    @CurrentUser() user: DMRUser,
  ): Promise<void> {
    return this.advertService.createAdvertAndRecallBankruptcyApplication(
      body,
      user,
    )
  }

  @Post('/template/recall-deceased')
  @LGResponse({ operationId: 'createAdvertAndRecallDeceasedApplication' })
  createAdvertAndRecallDeceasedApplication(
    @Body() body: CreateRecallDeceasedAdvertAndApplicationDto,
    @CurrentUser() user: DMRUser,
  ): Promise<void> {
    return this.advertService.createAdvertAndRecallDeceasedApplication(
      body,
      user,
    )
  }
}
