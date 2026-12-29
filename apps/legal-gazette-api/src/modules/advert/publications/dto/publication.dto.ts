import { IsOptional, IsString, IsUUID } from 'class-validator'

import { ApiProperty, PickType } from '@nestjs/swagger'

import {
  ApiDateTime,
  ApiDto,
  ApiOptionalDateTime,
  ApiOptionalEnum,
  ApiOptionalString,
  ApiOptionalUuid,
  ApiString,
  ApiUUId,
} from '@dmr.is/decorators'
import { Paging } from '@dmr.is/shared-dto'

import { AdvertVersionEnum } from '#src/core/enums/advert-version.enum'
import {
  AdvertPublicationDto,
  PublishedPublicationDto,
} from '#src/models/advert-publication.model'
import { LimitedPagingQuery } from '#src/modules/shared/dto/limited-paging.query'

export class PublicationPageVersionDto extends PickType(AdvertPublicationDto, [
  'id',
  'version',
  'isLegacy',
  'publishedAt',
  'pdfUrl',
] as const) {}

export class PublicationPageLabelDto {
  @ApiString()
  title!: string
}

/** The advert fields that the publication pages show. */
export class PublicationPageAdvertDto {
  @ApiUUId()
  id!: string

  @ApiString()
  title!: string

  @ApiOptionalString()
  publicationNumber?: string

  @ApiDto(PublicationPageLabelDto)
  category!: PublicationPageLabelDto

  @ApiDto(PublicationPageLabelDto)
  type!: PublicationPageLabelDto
}

export class AdvertPublicationDetailedDto {
  @ApiDto(PublicationPageVersionDto)
  publication!: PublicationPageVersionDto

  @ApiDto(PublicationPageAdvertDto)
  advert!: PublicationPageAdvertDto

  @ApiString()
  html!: string
}

export class UpdateAdvertPublicationDto {
  @ApiDateTime()
  scheduledAt!: Date
}

export class GetPublicationsDto {
  @ApiProperty({ type: [PublishedPublicationDto] })
  publications!: PublishedPublicationDto[]

  @ApiProperty({ type: Paging })
  paging!: Paging
}

export class GetCombinedHTMLDto {
  @ApiProperty({ type: [String] })
  @IsString({ each: true })
  publicationsHtml!: string[]
}

export class GetRelatedPublicationsDto extends PickType(GetPublicationsDto, [
  'publications',
] as const) {}

export class GetPublicationsQueryDto extends LimitedPagingQuery {
  @ApiOptionalUuid()
  advertId?: string

  @ApiOptionalString()
  search?: string

  @ApiOptionalDateTime()
  dateFrom?: Date

  @ApiOptionalDateTime()
  dateTo?: Date

  @ApiOptionalUuid()
  typeId?: string

  @ApiProperty({ type: [String], required: false })
  @IsOptional()
  @IsUUID('4', { each: true })
  categoryId?: string[]

  @ApiOptionalString()
  pdfUrl?: string

  @ApiOptionalEnum(AdvertVersionEnum, {
    enumName: 'AdvertVersionEnum',
  })
  version?: AdvertVersionEnum
}
