import { Module } from '@nestjs/common'
import { SequelizeModule } from '@nestjs/sequelize'

import { LGNationalRegistryProviderModule } from '../national-registry/national-registry.provider.module'
import { SubscriberAdminService } from './subscriber-admin.service'
import { ISubscriberAdminService } from './subscriber-admin.service.interface'

import { SubscriberModel } from '#lg-api/models/subscriber.model'

@Module({
  imports: [
    SequelizeModule.forFeature([SubscriberModel]),
    LGNationalRegistryProviderModule,
  ],
  controllers: [],
  providers: [
    {
      provide: ISubscriberAdminService,
      useClass: SubscriberAdminService,
    },
  ],
  exports: [ISubscriberAdminService],
})
export class SubscriberAdminProviderModule {}
