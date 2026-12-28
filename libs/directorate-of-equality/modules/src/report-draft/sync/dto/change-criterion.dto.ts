import {
  ApiEnum,
  ApiOptionalDto,
  ApiOptionalEnum,
  ApiOptionalNumber,
  ApiOptionalString,
  ApiOptionalUUID,
} from '@dmr.is/decorators'

import { MAX_CELL_TEXT_LENGTH } from '../../../import-upload/load-workbook'
import { ReportCriterionTypeEnum } from '../../../report-criterion/models/report-criterion.model'
import { MAX_TITLE_LENGTH } from '../../../report-excel/workbook.schema'
import { SyncMethodEnum } from '../sync-method.enum'

/**
 * Editable fields of a top-level criterion in a sync batch. All optional (flat
 * command DTO); title/weight/description/type are required for CREATE
 * (validated server-side).
 */
export class CriterionChangeDataDto {
  @ApiOptionalString({ minLength: 1, maxLength: MAX_TITLE_LENGTH })
  title?: string

  @ApiOptionalNumber({ description: 'Relative weight of this criterion.' })
  weight?: number

  @ApiOptionalString({ maxLength: MAX_CELL_TEXT_LENGTH })
  description?: string

  @ApiOptionalEnum(ReportCriterionTypeEnum, {
    enumName: 'ReportCriterionTypeEnum',
  })
  type?: ReportCriterionTypeEnum
}

/**
 * One criterion mutation in a sync batch. REMOVE cascades the whole subtree
 * (sub-criteria, steps, and the assignments pointing at those steps).
 */
export class ChangeCriterionDto {
  @ApiEnum(SyncMethodEnum, { enumName: 'SyncMethodEnum' })
  method!: SyncMethodEnum

  @ApiOptionalUUID({ description: 'Client-minted UUID of the criterion.' })
  id?: string

  @ApiOptionalDto(CriterionChangeDataDto)
  data?: CriterionChangeDataDto
}
