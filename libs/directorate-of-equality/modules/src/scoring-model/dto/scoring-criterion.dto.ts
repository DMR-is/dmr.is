import {
  ApiDtoArray,
  ApiEnum,
  ApiNumber,
  ApiOptionalEnum,
  ApiOptionalString,
  ApiString,
  ApiUUId,
} from '@dmr.is/decorators'

import { ReportCriterionTypeEnum } from '../../report-criterion/models/report-criterion.model'
import {
  MAX_DESCRIPTION_LENGTH,
  MAX_TITLE_LENGTH,
} from '../../report-excel/workbook.schema'
import { ApiExternalId, ApiOptionalExternalId } from './external-id.decorators'
import { ScoringSubCriterionDto } from './scoring-sub-criterion.dto'

export class ScoringCriterionDto {
  @ApiUUId()
  id!: string

  @ApiExternalId()
  externalId!: string | null

  @ApiEnum(ReportCriterionTypeEnum, { enumName: 'ReportCriterionTypeEnum' })
  type!: ReportCriterionTypeEnum

  @ApiString()
  title!: string

  @ApiString()
  description!: string

  @ApiNumber({
    description:
      'Derived, never stored: the sum of this criterion’s own sub-criteria weights. A criterion weight reaches no score — only sub-criterion weights do — so storing it separately could only disagree with the figures that count.',
  })
  weight!: number

  @ApiDtoArray(ScoringSubCriterionDto)
  subCriteria!: ScoringSubCriterionDto[]
}

export class CreateScoringCriterionDto {
  @ApiEnum(ReportCriterionTypeEnum, { enumName: 'ReportCriterionTypeEnum' })
  type!: ReportCriterionTypeEnum

  @ApiString({ minLength: 1, maxLength: MAX_TITLE_LENGTH })
  title!: string

  @ApiString({ minLength: 1, maxLength: MAX_DESCRIPTION_LENGTH })
  description!: string

  @ApiOptionalExternalId('the scoring model’s criteria')
  externalId?: string | null
}

/**
 * PATCH semantics: an omitted key is left alone, never cleared. The fields use
 * the `ApiOptional*` decorators rather than `required: false`, which only
 * relaxes the published document — class-validator still refuses the request.
 */
export class UpdateScoringCriterionDto {
  @ApiOptionalEnum(ReportCriterionTypeEnum, {
    enumName: 'ReportCriterionTypeEnum',
  })
  type?: ReportCriterionTypeEnum

  @ApiOptionalString({ minLength: 1, maxLength: MAX_TITLE_LENGTH })
  title?: string

  @ApiOptionalString({ minLength: 1, maxLength: MAX_DESCRIPTION_LENGTH })
  description?: string

  @ApiOptionalExternalId('the scoring model’s criteria')
  externalId?: string | null
}
