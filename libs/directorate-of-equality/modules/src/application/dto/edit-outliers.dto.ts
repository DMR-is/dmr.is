import { ArrayMaxSize, ArrayMinSize, IsInt } from 'class-validator'

import { ApiArray, ApiOptionalString, ApiString } from '@dmr.is/decorators'

import { MAX_OUTLIER_GROUPS, MAX_OUTLIER_TEXT_LENGTH } from '../../constants'
import { ApiLimitedDtoArray } from '../../limited-dto-array.decorator'
import { TrimString } from '../../report/lib/trim-string'
import {
  MAX_EMPLOYEES,
  MAX_TITLE_LENGTH,
} from '../../report-excel/workbook.schema'

/**
 * One outlier group in the edit payload. The applicant supplies the shared
 * explanation (all five fields; the four texts non-empty) plus the ordinals of the detected
 * outliers this group covers. Across the whole payload every detected outlier
 * must be covered by exactly one group (the service enforces the set-match and
 * no-ordinal-in-two-groups invariants before persisting).
 */
export class EditOutlierGroupDto {
  @ApiOptionalString({
    maxLength: MAX_TITLE_LENGTH,
    description:
      'Applicant-supplied label for the group. Not required to be unique. When omitted (the implicit single-group case) the server assigns a default name.',
  })
  name?: string

  @ApiString({ minLength: 1, maxLength: MAX_OUTLIER_TEXT_LENGTH })
  @TrimString()
  reason!: string

  @ApiString({ minLength: 1, maxLength: MAX_OUTLIER_TEXT_LENGTH })
  @TrimString()
  action!: string

  @ApiString({ minLength: 1, maxLength: MAX_TITLE_LENGTH })
  @TrimString()
  signatureName!: string

  @ApiString({ minLength: 1, maxLength: MAX_TITLE_LENGTH })
  @TrimString()
  signatureRole!: string

  @ApiString({
    format: 'date',
    example: '2027-03-01',
    description:
      'Date the company commits to having this group’s improvements completed by ("Dagsetning úrbóta"), as `YYYY-MM-DD`. Required alongside the rest of the explanation. Must be in the future and no more than three years out.',
  })
  remedyDate!: string

  @ApiArray({
    type: [Number],
    maxItems: MAX_EMPLOYEES,
    description:
      'The `ordinal` of each outlier employee in this group, as sent in the filing. Resolved against the canonical detected set from `report_result.outlier_analysis_snapshot`.',
  })
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_EMPLOYEES)
  @IsInt({ each: true })
  employeeOrdinals!: number[]
}

/**
 * Body for `PUT /api/v1/application/reports/:providerId/outliers`.
 *
 * Group-based all-or-none. The union of `employeeOrdinals` across all groups
 * must match the canonical detected outlier set exactly (every detected
 * ordinal covered once, no extras, no missing, no ordinal in two groups).
 * The edit replaces the report's grouping wholesale. When the report is in
 * status `POSTPONED`, a successful edit transitions it to `SUBMITTED` and emits
 * both an `EDITED` event and a `STATUS_CHANGED (POSTPONED → SUBMITTED)` event.
 * When the report is in status `IN_REVIEW` (correction path), status is
 * preserved and only an `EDITED` event is emitted.
 */
export class EditOutliersDto {
  @ApiLimitedDtoArray(EditOutlierGroupDto, MAX_OUTLIER_GROUPS, {
    description:
      'Outlier groups for the report. The union of their employee ordinals must cover every detected outlier exactly once.',
  })
  @ArrayMinSize(1)
  groups!: EditOutlierGroupDto[]
}
