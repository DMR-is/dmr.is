import { Module } from '@nestjs/common'
import { SequelizeModule } from '@nestjs/sequelize'

import { LGNationalRegistryProviderModule } from '../national-registry/national-registry.provider.module'
import { UsersService } from './users.service'
import { IUsersService } from './users.service.interface'

import { UserModel } from '#lg-api/models/users.model'

@Module({
  imports: [
    LGNationalRegistryProviderModule,
    SequelizeModule.forFeature([UserModel]),
  ],
  providers: [
    {
      provide: IUsersService,
      useClass: UsersService,
    },
  ],
  exports: [IUsersService],
})
export class UsersProviderModule {}
