import { IntersectionType } from '@nestjs/swagger'

import { ApiOptionalEnum } from '@dmr.is/decorators'
import { ApplicationTypeEnum } from '@dmr.is/legal-gazette-schemas'

import { ApplicationStatusEnum } from '#src/models/application.model'
import { LimitedPagingQuery } from '#src/modules/shared/dto/limited-paging.query'
import { QueryDto } from '#src/modules/shared/dto/query.dto'

export class GetMyApplicationsQueryDto extends IntersectionType(
  QueryDto,
  LimitedPagingQuery,
) {
  @ApiOptionalEnum(ApplicationTypeEnum, {
    enumName: 'ApplicationTypeEnum',
  })
  type?: ApplicationTypeEnum

  @ApiOptionalEnum(ApplicationStatusEnum, {
    enumName: 'ApplicationStatusEnum',
  })
  status?: ApplicationStatusEnum
}
