import { Max } from 'class-validator'

import {
  ApiEnum,
  ApiNumber,
  ApiOptionalNumber,
  ApiOptionalString,
  ApiString,
} from '@dmr.is/decorators'

import { ApiLimitedDtoArray } from '../../limited-dto-array.decorator'
import { GenderEnum } from '../../report/models/report.model'
import {
  MAX_PERSONAL_SUB_CRITERIA,
  MAX_TITLE_LENGTH,
} from '../../report-excel/workbook.schema'
import { ApiScoringHandle } from './external-id.decorators'

/**
 * Eight digits. Room for any payroll system's own employee numbers, inside the
 * `INTEGER` column, and too short to hold a kennitala, which must never be used
 * as an employee's number.
 */
export const MAX_EMPLOYEE_ORDINAL = 99_999_999

export class PartnerPersonalStepDto {
  @ApiScoringHandle(
    'A personal sub-criterion in the scoring model this filing names. Job-based ones belong to the employee’s job and are refused here.',
  )
  subCriterionId!: string

  @ApiScoringHandle(
    'Which þrep on that sub-criterion’s scale this employee sits at. Must belong to the sub-criterion named beside it.',
  )
  stepId!: string
}

/**
 * One employee, as a payroll system holds them.
 *
 * Everything here except `personalSteps` is payroll data. That one field is the
 * employer's assessment — around a tenth of the total weight — and no system
 * derives it; it is the reason a vendor still needs somewhere to collect input.
 *
 * The job is named by **id**, not by title. On the old contract an employee
 * carried a `roleTitle` that had to match a `roles[].title` string elsewhere in
 * the same payload; here the job already exists in the scoring model and a
 * mismatch is a 400 rather than a silently unmatched row.
 */
export class PartnerEmployeeDto {
  @ApiNumber({
    description: [
      'Your own number for this employee. It stands in for the person: no name or kennitala is sent, so only you and the employer can tell who it is.',
      '',
      '**Keep a record of which employee each number belongs to.** It is the only way to match our answers back to a person:',
      '',
      '- `outliers[].employeeOrdinal` from the dry run and from `GET /reports/{providerId}/outliers`, and `unexplainedOutlierOrdinals` from the submission, name the employees whose pay needs explaining.',
      '- `employeeOrdinals` in the outlier groups says which employees an explanation covers.',
      '- Reviewers see the number too, so a question about a report will refer to it.',
      '',
      'Any whole number from 1 to 99999999, unique within the filing. It does not have to start at 1 or be consecutive, so an internal employee number works, though a number made for this purpose is better because colleagues may recognise a real one. Never a kennitala. Use the same number for the same employee in the dry run, the submission and the explanations.',
    ].join('\n'),
    minimum: 1,
    maximum: MAX_EMPLOYEE_ORDINAL,
    example: 1042,
  })
  @Max(MAX_EMPLOYEE_ORDINAL)
  ordinal!: number

  @ApiScoringHandle('The job this employee holds, from the scoring model.')
  roleId!: string

  @ApiEnum(GenderEnum, { enumName: 'GenderEnum' })
  gender!: GenderEnum

  @ApiOptionalString({ nullable: true, maxLength: MAX_TITLE_LENGTH })
  field?: string | null

  @ApiOptionalString({ nullable: true, maxLength: MAX_TITLE_LENGTH })
  department?: string | null

  @ApiString({
    maxLength: MAX_TITLE_LENGTH,
    description: 'ISO date the employee started, `YYYY-MM-DD`.',
  })
  startDate!: string

  @ApiNumber({
    description:
      'Greiddar stundir í mánuðinum — the denominator of reglulegt tímakaup. Fixed overtime counts; incidental hours do not.',
  })
  paidHours!: number

  @ApiNumber({ description: 'Grunnlaun.' })
  baseSalary!: number

  @ApiOptionalNumber({ nullable: true })
  additionalFixedOvertime?: number | null

  @ApiOptionalNumber({ nullable: true })
  additionalFixedCarAllowance?: number | null

  @ApiOptionalNumber({ nullable: true })
  additionalFixedOther?: number | null

  @ApiOptionalNumber({ nullable: true })
  bonusOccasionalOvertime?: number | null

  @ApiOptionalNumber({ nullable: true })
  bonusOccasionalCarAllowance?: number | null

  @ApiOptionalNumber({ nullable: true })
  bonusOther?: number | null

  @ApiLimitedDtoArray(PartnerPersonalStepDto, MAX_PERSONAL_SUB_CRITERIA, {
    description:
      'Where this employee sits on each **personal** sub-criterion — the employer’s judgement, not payroll data. One entry per personal sub-criterion in the model; a model with none takes an empty array.',
  })
  personalSteps!: PartnerPersonalStepDto[]
}
