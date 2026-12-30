import { Max, Min } from 'class-validator'

import {
  ApiEnum,
  ApiNumber,
  ApiOptionalNumber,
  ApiOptionalString,
  ApiString,
} from '@dmr.is/decorators'

import {
  MAX_PAID_HOURS_PER_MONTH,
  MIN_PAID_HOURS_PER_MONTH,
} from '../../constants'
import { ApiLimitedDtoArray } from '../../limited-dto-array.decorator'
import { GenderEnum } from '../../report/models/report.model'
import { ReportCriterionTypeEnum } from '../../report-criterion/models/report-criterion.model'
import {
  MAX_CRITERIA,
  MAX_DESCRIPTION_LENGTH,
  MAX_EMPLOYEES,
  MAX_PERSONAL_SUB_CRITERIA,
  MAX_ROLES,
  MAX_STEPS,
  MAX_SUB_CRITERIA_PER_CRITERION,
  MAX_TITLE_LENGTH,
  MAX_TOTAL_SUB_CRITERIA,
  MAX_WEIGHT,
  MIN_WEIGHT,
} from '../workbook.schema'

export class ParsedSubCriterionStepDto {
  @ApiNumber()
  order!: number

  @ApiString({ maxLength: MAX_DESCRIPTION_LENGTH })
  description!: string

  @ApiNumber({
    description:
      'Derived by the server from the step order, the number of steps and the sub-criterion weight. A value sent in is ignored.',
  })
  score!: number
}

export class ParsedSubCriterionDto {
  @ApiString({ maxLength: MAX_TITLE_LENGTH })
  title!: string

  @ApiString({ maxLength: MAX_DESCRIPTION_LENGTH })
  description!: string

  @ApiNumber({ minimum: MIN_WEIGHT, maximum: MAX_WEIGHT })
  @Min(MIN_WEIGHT)
  @Max(MAX_WEIGHT)
  weight!: number

  @ApiLimitedDtoArray(ParsedSubCriterionStepDto, MAX_STEPS)
  steps!: ParsedSubCriterionStepDto[]
}

export class ParsedCriterionDto {
  @ApiEnum(ReportCriterionTypeEnum)
  type!: ReportCriterionTypeEnum

  @ApiString({ maxLength: MAX_TITLE_LENGTH })
  title!: string

  @ApiString({ maxLength: MAX_DESCRIPTION_LENGTH })
  description!: string

  @ApiNumber({ minimum: MIN_WEIGHT, maximum: MAX_WEIGHT })
  @Min(MIN_WEIGHT)
  @Max(MAX_WEIGHT)
  weight!: number

  @ApiLimitedDtoArray(ParsedSubCriterionDto, MAX_SUB_CRITERIA_PER_CRITERION)
  subCriteria!: ParsedSubCriterionDto[]
}

export class ParsedStepAssignmentDto {
  @ApiString({ maxLength: MAX_TITLE_LENGTH })
  criterionTitle!: string

  @ApiString({ maxLength: MAX_TITLE_LENGTH })
  subTitle!: string

  @ApiNumber()
  stepOrder!: number
}

export class ParsedRoleDto {
  @ApiString({ maxLength: MAX_TITLE_LENGTH })
  title!: string

  @ApiLimitedDtoArray(ParsedStepAssignmentDto, MAX_TOTAL_SUB_CRITERIA)
  stepAssignments!: ParsedStepAssignmentDto[]
}

export class ParsedEmployeeDto {
  @ApiNumber()
  ordinal!: number

  /**
   * Pseudonymous display handle the app-system uses in place of the
   * employee's real name. Format: `{3-uppercase-letters}-{padded-ordinal}`
   * e.g. `KVZ-001`. The prefix is a random 3-letter code generated once per
   * `/import` request (same for every employee in that import). It is NOT a
   * stable key across imports — the app-system attaches its own stable
   * identity when it persists the report.
   */
  @ApiString({ maxLength: MAX_TITLE_LENGTH })
  identifier!: string

  @ApiString({ maxLength: MAX_TITLE_LENGTH })
  roleTitle!: string

  @ApiEnum(GenderEnum)
  gender!: GenderEnum

  @ApiOptionalString({ nullable: true, maxLength: MAX_TITLE_LENGTH })
  field!: string | null

  @ApiOptionalString({ nullable: true, maxLength: MAX_TITLE_LENGTH })
  department!: string | null

  @ApiString({ maxLength: MAX_TITLE_LENGTH })
  startDate!: string

  @ApiNumber({
    description:
      'Greiddar stundir í mánuðinum, fastar yfirvinnustundir meðtaldar en ekki tilfallandi greiddar stundir. Nefnari reglulegs tímakaups.',
    minimum: MIN_PAID_HOURS_PER_MONTH,
    maximum: MAX_PAID_HOURS_PER_MONTH,
  })
  @Min(MIN_PAID_HOURS_PER_MONTH)
  @Max(MAX_PAID_HOURS_PER_MONTH)
  paidHours!: number

  @ApiNumber()
  baseSalary!: number

  // ── Viðbótarlaun — fastar greiðslur aðrar en grunnlaun (Launagögn J–L) ──
  @ApiOptionalNumber({ nullable: true })
  additionalFixedOvertime?: number | null

  @ApiOptionalNumber({ nullable: true })
  additionalFixedCarAllowance?: number | null

  @ApiOptionalNumber({ nullable: true })
  additionalFixedOther?: number | null

  // ── Aukagreiðslur — tilfallandi greiðslur (Launagögn M–O). Reported
  //    on their own; NOT part of regluleg laun or reglulegt tímakaup. ──
  @ApiOptionalNumber({ nullable: true })
  bonusOccasionalOvertime?: number | null

  @ApiOptionalNumber({ nullable: true })
  bonusOccasionalCarAllowance?: number | null

  @ApiOptionalNumber({ nullable: true })
  bonusOther?: number | null

  @ApiLimitedDtoArray(ParsedStepAssignmentDto, MAX_PERSONAL_SUB_CRITERIA)
  personalStepAssignments!: ParsedStepAssignmentDto[]
}

/**
 * The shape `/import` returns. Contains only data that lives in the workbook:
 * criteria tree, roles, employees. Report-level metadata (admin / contact
 * details) and company identification come from the app-system's auth
 * context, not from us — including them here would be echoing back the
 * caller's own input.
 */
export class ParsedReportDto {
  @ApiLimitedDtoArray(ParsedCriterionDto, MAX_CRITERIA)
  criteria!: ParsedCriterionDto[]

  @ApiLimitedDtoArray(ParsedRoleDto, MAX_ROLES)
  roles!: ParsedRoleDto[]

  @ApiLimitedDtoArray(ParsedEmployeeDto, MAX_EMPLOYEES)
  employees!: ParsedEmployeeDto[]
}
