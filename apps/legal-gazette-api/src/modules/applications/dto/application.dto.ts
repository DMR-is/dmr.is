import { ApiOptionalEnum } from '@dmr.is/decorators'
import { ApplicationTypeEnum } from '@dmr.is/legal-gazette-schemas'

import { ApplicationStatusEnum } from '#lg-api/models/application.model'
import { QueryDto } from '#lg-api/modules/shared/dto/query.dto'

export class GetMyApplicationsQueryDto extends QueryDto {
  @ApiOptionalEnum(ApplicationTypeEnum, {
    enumName: 'ApplicationTypeEnum',
  })
  type?: ApplicationTypeEnum

  @ApiOptionalEnum(ApplicationStatusEnum, {
    enumName: 'ApplicationStatusEnum',
  })
  status?: ApplicationStatusEnum
}
