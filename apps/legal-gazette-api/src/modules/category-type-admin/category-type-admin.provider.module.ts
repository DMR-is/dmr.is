import { Module } from '@nestjs/common'
import { SequelizeModule } from '@nestjs/sequelize'

import { AdvertModel } from '#src/models/advert.model'
import { CategoryModel } from '#src/models/category.model'
import { CategoryTypeChangeLogModel } from '#src/models/category-type-change-log.model'
import { TypeModel } from '#src/models/type.model'
import { TypeCategoriesModel } from '#src/models/type-categories.model'

import { CategoryTypeAdminService } from './category-type-admin.service'
import { ICategoryTypeAdminService } from './category-type-admin.service.interface'

@Module({
  imports: [
    SequelizeModule.forFeature([
      CategoryModel,
      TypeModel,
      TypeCategoriesModel,
      AdvertModel,
      CategoryTypeChangeLogModel,
    ]),
  ],
  providers: [
    {
      provide: ICategoryTypeAdminService,
      useClass: CategoryTypeAdminService,
    },
  ],
  exports: [ICategoryTypeAdminService],
})
export class CategoryTypeAdminProviderModule {}
