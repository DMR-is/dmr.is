import { Controller, Get, Query, UseGuards } from '@nestjs/common'
import { ApiBearerAuth } from '@nestjs/swagger'

import { TokenJwtAuthGuard } from '@dmr.is/shared-modules'

import { AdminAccess } from '#lg-api/core/decorators/admin.decorator'
import { LGResponse } from '#lg-api/core/decorators/lg-response.decorator'
import { AuthorizationGuard } from '#lg-api/core/guards/authorization.guard'
import { PublicOrApplicationWebScopes } from '#lg-api/core/guards/scope-guards/scopes.decorator'
import { CategoryDto, CategoryModel } from '#lg-api/models/category.model'
import { TypeModel } from '#lg-api/models/type.model'

import { BaseEntityController } from '../base-entity.controller'
import {
  GetCategoriesDto,
  GetCategoriesQueryDto,
} from '../dto/base-entity-query.dto'

// Access: Admin users OR public-web users OR application-web users
@Controller({
  path: 'categories',
  version: '1',
})
@ApiBearerAuth()
@UseGuards(TokenJwtAuthGuard, AuthorizationGuard)
@PublicOrApplicationWebScopes()
@AdminAccess()
export class CategoryController extends BaseEntityController<
  typeof CategoryModel,
  CategoryDto
> {
  constructor() {
    super(CategoryModel)
  }

  @Get()
  @LGResponse({ operationId: 'getCategories', type: GetCategoriesDto })
  async findAll(
    @Query() query: GetCategoriesQueryDto,
  ): Promise<GetCategoriesDto> {
    const categories = await super.findAll({
      where: query.excludeUnassignable ? { active: true } : undefined,
      include: [
        {
          model: TypeModel,
          where: query.type ? { id: query.type } : undefined,
        },
      ],
    })

    return {
      categories: categories,
    }
  }
}
