import {
  CreateCommunicationChannelDto,
  UpdateCommunicationChannelDto,
} from './dto/communication-channel.dto'

import { CommunicationChannelDto } from '#lg-api/models/communication-channel.model'

export interface ICommunicationChannelService {
  createChannel(
    advertId: string,
    body: CreateCommunicationChannelDto,
  ): Promise<CommunicationChannelDto>

  deleteChannel(advertId: string, channelId: string): void

  updateChannel(
    advertId: string,
    channelId: string,
    body: UpdateCommunicationChannelDto,
  ): Promise<CommunicationChannelDto>
}

export const ICommunicationChannelService = Symbol(
  'ICommunicationChannelService',
)
