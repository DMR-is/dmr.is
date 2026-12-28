import { Type } from 'class-transformer'
import { IsNumber, IsOptional } from 'class-validator'

import { ApiProperty } from '@nestjs/swagger'

import { ApiOptionalDateTime } from '@dmr.is/decorators'
import { Paging } from '@dmr.is/shared-dto'

import { IssueDto } from '#src/models/issues.model'
import { LimitedPagingQuery } from '#src/modules/shared/dto/limited-paging.query'

export class GetIssuesDto {
  @ApiProperty({
    type: [IssueDto],
  })
  issues!: IssueDto[]

  @ApiProperty({ type: Paging })
  paging!: Paging
}

export class GetIssuesQuery extends LimitedPagingQuery {
  @ApiOptionalDateTime()
  dateFrom?: Date

  @ApiOptionalDateTime()
  dateTo?: Date

  @ApiProperty({ type: Number, required: false })
  @IsOptional()
  @Type(() => Number)
  @IsNumber()
  year?: number
}
