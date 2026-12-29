import { IsNumber, IsOptional, Max, Min } from 'class-validator'

import { ApiProperty } from '@nestjs/swagger'

import { DEFAULT_PAGE_SIZE, PAGING_MAXIMUM_PAGE_SIZE } from '@dmr.is/constants'
import { PagingQuery } from '@dmr.is/shared-dto'

/** `PagingQuery` with a maximum `pageSize`, for lists outside the staff web. */
export class LimitedPagingQuery extends PagingQuery {
  @ApiProperty({
    required: false,
    type: Number,
    example: 10,
    name: 'pageSize',
    default: DEFAULT_PAGE_SIZE,
    minimum: 1,
    maximum: PAGING_MAXIMUM_PAGE_SIZE,
  })
  // Restated, not inherited: class-validator drops a parent's rules for a
  // property the subclass decorates.
  @IsOptional()
  @IsNumber()
  @Min(1)
  @Max(PAGING_MAXIMUM_PAGE_SIZE)
  declare pageSize: number
}
