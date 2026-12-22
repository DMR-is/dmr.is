import { Module } from '@nestjs/common'

import { AdvertPublicationController } from './publication.controller'
import { PublicationProviderModule } from './publication.provider.module'

import { AdvertGuardsModule } from '#lg-api/core/guards/advert-guards/advert-guards.module'

@Module({
  imports: [PublicationProviderModule, AdvertGuardsModule],
  controllers: [AdvertPublicationController],
})
export class PublicationControllerModule {}
