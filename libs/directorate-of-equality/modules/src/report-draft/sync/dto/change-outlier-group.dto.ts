import {
  ApiEnum,
  ApiOptionalDto,
  ApiOptionalString,
  ApiOptionalUUID,
} from '@dmr.is/decorators'

import { MAX_TITLE_LENGTH } from '../../../report-excel/workbook.schema'
import { MAX_OUTLIER_TEXT_LENGTH } from '../../limits/draft-limits'
import { SyncMethodEnum } from '../sync-method.enum'

/**
 * Editable fields of an outlier group in a sync batch. `name` is required for
 * CREATE. The five explanation fields are all-or-none (validated server-side):
 * provide all five, with the four texts non-empty (explained), or none
 * (not-yet-explained).
 */
export class OutlierGroupChangeDataDto {
  @ApiOptionalString({ minLength: 1, maxLength: MAX_TITLE_LENGTH })
  name?: string

  @ApiOptionalString({ nullable: true, maxLength: MAX_OUTLIER_TEXT_LENGTH })
  reason?: string | null

  @ApiOptionalString({ nullable: true, maxLength: MAX_OUTLIER_TEXT_LENGTH })
  action?: string | null

  @ApiOptionalString({ nullable: true, maxLength: MAX_TITLE_LENGTH })
  signatureName?: string | null

  @ApiOptionalString({ nullable: true, maxLength: MAX_TITLE_LENGTH })
  signatureRole?: string | null

  @ApiOptionalString({
    nullable: true,
    format: 'date',
    example: '2027-03-01',
    description:
      'Date the company commits to having this group’s improvements completed by ("Dagsetning úrbóta"), as `YYYY-MM-DD`. Must be in the future and no more than three years out.',
  })
  remedyDate?: string | null
}

/**
 * One outlier-group mutation in a sync batch. REMOVE fails (409) if any employee
 * is still a member — reassign membership via the employee commands first.
 */
export class ChangeOutlierGroupDto {
  @ApiEnum(SyncMethodEnum, { enumName: 'SyncMethodEnum' })
  method!: SyncMethodEnum

  @ApiOptionalUUID({ description: 'Client-minted UUID of the outlier group.' })
  id?: string

  @ApiOptionalDto(OutlierGroupChangeDataDto)
  data?: OutlierGroupChangeDataDto
}
