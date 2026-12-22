import { Module } from '@nestjs/common'
import { SequelizeModule } from '@nestjs/sequelize'

import { CommunicationChannelService } from './communication-channel.service'
import { ICommunicationChannelService } from './communication-channel.service.interface'

import { AdvertModel } from '#lg-api/models/advert.model'
import { CommunicationChannelModel } from '#lg-api/models/communication-channel.model'

@Module({
  imports: [
    SequelizeModule.forFeature([CommunicationChannelModel, AdvertModel]),
  ],
  providers: [
    {
      provide: ICommunicationChannelService,
      useClass: CommunicationChannelService,
    },
  ],
  exports: [ICommunicationChannelService],
})
export class CommunicationChannelProviderModule {}
