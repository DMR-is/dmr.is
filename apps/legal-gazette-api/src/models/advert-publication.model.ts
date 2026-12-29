// Association annotations use a type-only alias - see `models.md`.
import endOfDay from 'date-fns/endOfDay'
import startOfDay from 'date-fns/startOfDay'
import { BulkCreateOptions, Op, WhereOptions } from 'sequelize'
import {
  BeforeBulkCreate,
  BeforeCreate,
  BelongsTo,
  Column,
  DataType,
  DefaultScope,
  ForeignKey,
  Scopes,
} from 'sequelize-typescript'

import { BadRequestException } from '@nestjs/common'
import { ApiProperty, OmitType, PickType } from '@nestjs/swagger'

import { ApiDateTime, ApiOptionalDateTime } from '@dmr.is/decorators'
import { ParanoidModel, ParanoidTable } from '@dmr.is/shared-models-base'

import { LegalGazetteModels } from '../core/constants'
import { AdvertVersionEnum } from '../core/enums/advert-version.enum'
import { mapVersionToIndex } from '../core/utils'
import type { GetPublicationsQueryDto } from '../modules/advert/publications/dto/publication.dto'
import type { AdvertModel as AdvertModelRef } from './advert.model'
import { AdvertModel } from './advert.model'
import { CategoryDto, CategoryModel } from './category.model'
import { TypeDto, TypeIdEnum, TypeModel } from './type.model'

export type AdvertPublicationsAttributes = {
  advertId: string
  scheduledAt: Date
  publishedAt: Date | null
  versionNumber: number
  pdfUrl?: string
  publishedHtml?: string | null
}

export type AdvertPublicationsCreateAttributes = {
  advertId?: string
  scheduledAt: Date
  publishedAt?: Date | null
  versionNumber?: number
  pdfUrl?: string
  publishedHtml?: string | null
}

@ParanoidTable({ tableName: LegalGazetteModels.ADVERT_PUBLICATION })
@DefaultScope(() => ({
  order: [['scheduledAt', 'ASC']],
}))
@Scopes(() => ({
  published: (
    query?: GetPublicationsQueryDto,
    advertScope: 'detailed' | 'html' = 'detailed',
  ) => {
    const publicationWhereOptions: WhereOptions = {
      publishedAt: {
        [Op.ne]: null,
      },
    }

    if (!query) {
      return {
        where: publicationWhereOptions,
        include: [
          {
            model: AdvertModel,
            required: true,
            attributes: [
              'id',
              'title',
              'typeId',
              'categoryId',
              'publicationNumber',
              'createdBy',
              'legacyId',
            ],
            include: [{ model: TypeModel }, { model: CategoryModel }],
          },
        ],
        order: [['publishedAt', 'DESC']],
      }
    }

    if (query.dateFrom && query.dateTo) {
      Object.assign(publicationWhereOptions, {
        publishedAt: {
          [Op.between]: [startOfDay(query.dateFrom), endOfDay(query.dateTo)],
        },
      })
    } else if (query.dateFrom) {
      Object.assign(publicationWhereOptions, {
        publishedAt: { [Op.gte]: startOfDay(query.dateFrom) },
      })
    } else if (query.dateTo) {
      Object.assign(publicationWhereOptions, {
        publishedAt: { [Op.lte]: endOfDay(query.dateTo) },
      })
    }

    if (query.version) {
      const index = mapVersionToIndex(query.version)
      Object.assign(publicationWhereOptions, {
        versionNumber: index,
      })
    }

    const advertWhereOptions: WhereOptions = {}

    if (query.advertId) {
      Object.assign(advertWhereOptions, {
        id: query.advertId,
      })
    }

    if (query.search) {
      // publication numbers are 11 digits long
      if (query.search.length === 11 && !isNaN(Number(query.search))) {
        // If the search term is exactly 11 characters long and is a number, we assume it's a publication number
        Object.assign(advertWhereOptions, {
          publicationNumber: query.search,
        })
      } else {
        Object.assign(advertWhereOptions, {
          [Op.or]: {
            title: {
              [Op.iLike]: `%${query.search}%`,
            },
            publicationNumber: {
              [Op.iLike]: `%${query.search}%`,
            },
          },
        })
      }
    }

    if (query.typeId) {
      Object.assign(advertWhereOptions, {
        typeId: { [Op.eq]: query.typeId },
      })
    }

    if (query.categoryId) {
      Object.assign(advertWhereOptions, {
        categoryId: {
          [Op.eq]: query.categoryId,
        },
      })
    }

    return {
      where: publicationWhereOptions,
      include: [
        {
          model: AdvertModel.scope(advertScope),
          required: true,
          where: advertWhereOptions,
        },
      ],
      order: [['publishedAt', 'DESC']],
    }
  },
}))
export class AdvertPublicationModel extends ParanoidModel<
  AdvertPublicationsAttributes,
  AdvertPublicationsCreateAttributes
> {
  @Column({ type: DataType.UUID, allowNull: false })
  @ForeignKey(() => AdvertModel)
  @ApiProperty({ type: String })
  advertId!: string

  @Column({ type: DataType.DATE, allowNull: false })
  @ApiProperty({ type: String })
  scheduledAt!: Date

  @Column({ type: DataType.DATE })
  @ApiProperty({ type: String, required: false })
  publishedAt!: Date | null

  @Column({ type: DataType.INTEGER, defaultValue: '1' })
  @ApiProperty({ type: Number })
  versionNumber!: number

  @Column({ field: 'pdf_url', allowNull: true })
  @ApiProperty({ type: String, required: false })
  pdfUrl?: string

  @Column({ field: 'published_html', type: DataType.TEXT, allowNull: true })
  @ApiProperty({ type: String, required: false })
  publishedHtml?: string | null

  @Column({ type: DataType.VIRTUAL })
  get isPublished(): boolean {
    return this.publishedAt !== null
  }

  @Column({ type: DataType.VIRTUAL })
  get versionLetter(): AdvertVersionEnum {
    const letter = String.fromCharCode(64 + this.versionNumber)

    if (
      Object.values(AdvertVersionEnum).includes(letter as AdvertVersionEnum)
    ) {
      return letter as AdvertVersionEnum
    }

    throw new Error('Invalid version letter')
  }

  @BelongsTo(() => AdvertModel)
  advert!: AdvertModelRef

  /** Pass the advert when the publication was loaded through it: `advert` is not set then. */
  getPublishedHtml(advert: AdvertModelRef = this.advert): string {
    if (this.publishedHtml) {
      return this.publishedHtml
    }

    return advert.htmlMarkup(this.versionLetter)
  }

  @BeforeCreate
  static async validate(model: AdvertPublicationModel) {
    const advert = await AdvertModel.findByPkOrThrow(model.advertId, {
      attributes: ['id', 'typeId'],
    })

    switch (advert.typeId) {
      case TypeIdEnum.DIVISION_MEETING: {
        if (model.versionNumber > 1) {
          throw new BadRequestException(
            'Division meeting adverts can only have one version',
          )
        }

        break
      }
      default: {
        if (model.versionNumber > 3) {
          throw new BadRequestException(
            'Max three versions are allowed for this advert type',
          )
        }
      }
    }
  }

  static fromModel(model: AdvertPublicationModel): AdvertPublicationDto {
    return {
      id: model.id,
      advertId: model.advertId,
      scheduledAt: model.scheduledAt,
      publishedAt: model.publishedAt ?? undefined,
      version: model.versionLetter,
      isLegacy: model.advert?.legacyId ? true : false,
      pdfUrl: model?.pdfUrl,
    }
  }

  fromModel(): AdvertPublicationDto {
    return AdvertPublicationModel.fromModel(this)
  }

  static fromModelToPublishedDto(
    model: AdvertPublicationModel,
  ): PublishedPublicationDto {
    if (!model.publishedAt) {
      throw new Error('Publication is not published')
    }

    if (!model.advert.publicationNumber) {
      throw new Error('Advert is not loaded')
    }

    return {
      ...this.fromModel(model),
      category: model.advert.category.fromModel(),
      type: model.advert.type.fromModel(),
      title: model.advert.title,
      publishedAt: model.publishedAt,
      publicationNumber: model.advert.publicationNumber,
      createdBy: model.advert.createdBy,
    }
  }

  fromModelToPublishedDto(): PublishedPublicationDto {
    return AdvertPublicationModel.fromModelToPublishedDto(this)
  }
}

export class AdvertPublicationDto extends PickType(AdvertPublicationModel, [
  'id',
  'advertId',
  'pdfUrl',
] as const) {
  @ApiDateTime()
  scheduledAt!: Date

  @ApiOptionalDateTime()
  publishedAt?: Date

  @ApiProperty({ type: Boolean })
  isLegacy!: boolean

  @ApiProperty({ enum: AdvertVersionEnum, enumName: 'AdvertVersionEnum' })
  version!: AdvertVersionEnum
}

export class PublishedPublicationDto extends OmitType(AdvertPublicationDto, [
  'scheduledAt',
  'publishedAt',
] as const) {
  @ApiDateTime()
  publishedAt!: Date

  @ApiProperty({ type: TypeDto })
  type!: TypeDto

  @ApiProperty({ type: CategoryDto })
  category!: CategoryDto

  @ApiProperty({ type: String })
  title!: string

  @ApiProperty({ type: String })
  publicationNumber!: string

  @ApiProperty({ type: String })
  createdBy!: string
}
