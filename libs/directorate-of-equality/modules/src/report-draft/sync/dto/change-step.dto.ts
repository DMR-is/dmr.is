import {
  ApiEnum,
  ApiOptionalDto,
  ApiOptionalNumber,
  ApiOptionalString,
  ApiOptionalUUID,
} from '@dmr.is/decorators'

import { MAX_DESCRIPTION_LENGTH } from '../../../report-excel/workbook.schema'
import { SyncMethodEnum } from '../sync-method.enum'

/**
 * Editable fields of a scoring step in a sync batch. `subCriterionId` (the
 * parent) is required for CREATE, and so are order and description (validated
 * server-side). There is no score: the server derives it, see `recomputeScores`.
 */
export class StepChangeDataDto {
  @ApiOptionalUUID({
    description: 'Id of the parent sub-criterion on the same draft (CREATE).',
  })
  subCriterionId?: string

  @ApiOptionalNumber({
    description: 'Ordering position of the step within its sub-criterion.',
  })
  order?: number

  @ApiOptionalString({ maxLength: MAX_DESCRIPTION_LENGTH })
  description?: string
}

/**
 * One scoring-step mutation in a sync batch. REMOVE destroys the join rows
 * pointing at the step, but the classifications they carried are not lost: sync
 * re-homes each one to the nearest surviving step of the same sub-criterion,
 * preferring a lower order. See `syncDraft` and `clampOrphanedAssignments`.
 */
export class ChangeStepDto {
  @ApiEnum(SyncMethodEnum, { enumName: 'SyncMethodEnum' })
  method!: SyncMethodEnum

  @ApiOptionalUUID({ description: 'Client-minted UUID of the step.' })
  id?: string

  @ApiOptionalDto(StepChangeDataDto)
  data?: StepChangeDataDto
}
