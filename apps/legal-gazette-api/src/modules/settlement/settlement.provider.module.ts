import { Module } from '@nestjs/common'
import { SequelizeModule } from '@nestjs/sequelize'

import { SettlementService } from './settlement.service'
import { ISettlementService } from './settlement.service.interface'

import { SettlementModel } from '#lg-api/models/settlement.model'

@Module({
  imports: [SequelizeModule.forFeature([SettlementModel])],
  providers: [
    {
      provide: ISettlementService,
      useClass: SettlementService,
    },
  ],
  exports: [ISettlementService],
})
export class SettlementProviderModule {}
