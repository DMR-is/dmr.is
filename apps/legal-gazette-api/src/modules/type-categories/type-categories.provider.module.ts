import { Module } from '@nestjs/common'
import { SequelizeModule } from '@nestjs/sequelize'

import { TypeCategoriesService } from './type-categories.service'
import { ITypeCategoriesService } from './type-categories.service.interface'

import { TypeModel } from '#lg-api/models/type.model'

@Module({
  imports: [SequelizeModule.forFeature([TypeModel])],
  controllers: [],
  providers: [
    {
      provide: ITypeCategoriesService,
      useClass: TypeCategoriesService,
    },
  ],
  exports: [ITypeCategoriesService],
})
export class TypeCategoriesProviderModule {}
