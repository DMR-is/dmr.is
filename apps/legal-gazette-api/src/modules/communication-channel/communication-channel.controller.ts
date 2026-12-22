import {
  Body,
  Controller,
  Delete,
  Inject,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common'
import { ApiBearerAuth } from '@nestjs/swagger'

import { TokenJwtAuthGuard } from '@dmr.is/shared-modules'

import { AdminAccess } from '#lg-api/core/decorators/admin.decorator'
import { LGResponse } from '#lg-api/core/decorators/lg-response.decorator'
import { AuthorizationGuard } from '#lg-api/core/guards/authorization.guard'
import { CommunicationChannelDto } from '#lg-api/models/communication-channel.model'

import {
  CreateCommunicationChannelDto,
  UpdateCommunicationChannelDto,
} from './dto/communication-channel.dto'
import { ICommunicationChannelService } from './communication-channel.service.interface'

@Controller({
  path: ':advertId/communication-channels',
  version: '1',
})
@ApiBearerAuth()
@UseGuards(TokenJwtAuthGuard, AuthorizationGuard)
@AdminAccess()
export class CommunicationChannelController {
  constructor(
    @Inject(ICommunicationChannelService)
    private readonly communicationChannelService: ICommunicationChannelService,
  ) {}

  @Post()
  @LGResponse({
    operationId: 'createCommunicationChannel',
    type: CommunicationChannelDto,
    status: 201,
  })
  async createChannel(
    @Param('advertId') advertId: string,
    @Body() body: CreateCommunicationChannelDto,
  ): Promise<CommunicationChannelDto> {
    return this.communicationChannelService.createChannel(advertId, body)
  }

  @Patch(':channelId')
  @LGResponse({
    operationId: 'updateCommunicationChannel',
    type: CommunicationChannelDto,
  })
  async updateChannel(
    @Param('advertId') advertId: string,
    @Param('channelId') channelId: string,
    @Body() body: UpdateCommunicationChannelDto,
  ): Promise<CommunicationChannelDto> {
    return this.communicationChannelService.updateChannel(
      advertId,
      channelId,
      body,
    )
  }

  @Delete(':channelId')
  @LGResponse({
    operationId: 'deleteCommunicationChannel',
  })
  async deleteChannel(
    @Param('advertId') advertId: string,
    @Param('channelId') channelId: string,
  ): Promise<void> {
    return this.communicationChannelService.deleteChannel(advertId, channelId)
  }
}
