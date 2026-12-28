import {
  ArrayMaxSize,
  ArrayMinSize,
  IsEmail,
  IsInt,
  Min,
} from 'class-validator'

import {
  ApiArray,
  ApiBoolean,
  ApiDto,
  ApiDtoArray,
  ApiEnum,
  ApiNumber,
  ApiOptionalBoolean,
  ApiOptionalString,
  ApiOptionalUUID,
  ApiString,
  ApiUUID,
} from '@dmr.is/decorators'

import { MAX_OUTLIER_GROUPS, MAX_OUTLIER_TEXT_LENGTH } from '../../constants'
import { ApiOptionalLimitedDtoArray } from '../../limited-dto-array.decorator'
import { TrimString } from '../../report/lib/trim-string'
import {
  GenderEnum,
  ReportProviderEnum,
  SalaryDataBasisEnum,
} from '../../report/models/report.enums'
import { ParsedReportDto } from '../../report-excel/dto/parsed-report.dto'
import {
  MAX_EMPLOYEES,
  MAX_TITLE_LENGTH,
} from '../../report-excel/workbook.schema'

/**
 * One outlier group the company defined after the salary-analysis preview step
 * (see `db/README.md` Notes / open questions). Persisted into
 * `report_outlier_group`, with one `report_employee_outlier` row per covered
 * employee pointing at it.
 *
 * Only used when the parent report is NOT postponed — see
 * `CreateReportDto.outliersPostponed`. The applicant supplies the shared
 * explanation (all five fields required; the four texts non-empty) plus the
 * ordinals of the detected outliers this group covers. Across all groups every detected
 * outlier must be covered by exactly one group (validated server-side). When
 * the parent is postponed, no groups are created — the outlier rows are
 * written with `group_id = NULL` and resolved later via the outliers edit
 * endpoint.
 */
export class CreateReportOutlierGroupDto {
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
      'Date the company commits to having this group’s improvements completed by ("Dagsetning úrbóta"), as `YYYY-MM-DD`. Required alongside the rest of the explanation. Must be in the future and no more than three years out — the next reporting cycle, beyond which the date belongs to a period this report cannot speak for.',
  })
  remedyDate!: string

  @ApiArray({
    type: [Number],
    maxItems: MAX_EMPLOYEES,
    description:
      'The `ordinal` of each employee this group covers, as sent in the filing.',
  })
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_EMPLOYEES)
  @IsInt({ each: true })
  employeeOrdinals!: number[]
}

export class CreateReportCompanySnapshotDto {
  @ApiUUID({ description: 'FK to the live company row' })
  companyId!: string

  @ApiOptionalUUID({
    nullable: true,
    description:
      'Parent company FK (nullable). Null on the top-level reporting company; set on each subsidiary.',
  })
  parentCompanyId!: string | null

  @ApiString()
  name!: string

  @ApiString()
  nationalId!: string

  @ApiString()
  address!: string

  @ApiString()
  city!: string

  @ApiString()
  postcode!: string

  @ApiString()
  isatCategory!: string
}

/**
 * Request body for `POST /api/v1/reports/salary`. Combines submission
 * metadata that the application/auth context owns with the parsed workbook
 * payload that `POST /api/v1/reports/excel/import` returned earlier.
 *
 * The report identifier is not part of this payload: it is a meaningless
 * pseudonymous handle, minted by `ReportCreateService` when the row is created.
 *
 * `identifier` was accepted here until #1406 — see db/README.md → "Report
 * identifier" for the island.is client change that pairs with its removal.
 */
export class CreateReportDto {
  // `ApiOptionalUUID`, not `ApiUUID`: the latter is `ApiProperty` + `IsUUID()`
  // with no `IsOptional()`, so making the field optional in TypeScript alone
  // left the validator demanding it. `POST report-create/salary` takes this DTO
  // as a live `@Body()` behind the global pipe, so omitting the field — exactly
  // what the description invites — failed with a 400 before any resolution ran.
  // The partner path never noticed: it builds the DTO server-side and never
  // crosses the pipe.
  @ApiOptionalUUID({
    description:
      'FK to the approved EQUALITY report this salary was audited against. Omit it to have the creation service resolve the company’s active one — which is what the partner API does, since its contract does not carry the field.',
  })
  equalityReportId?: string

  @ApiBoolean()
  importedFromExcel!: boolean

  @ApiEnum(ReportProviderEnum)
  providerType!: ReportProviderEnum

  @ApiOptionalString({ nullable: true })
  providerId!: string | null

  @ApiString()
  companyAdminName!: string

  @ApiOptionalString({
    nullable: true,
    description: 'Job title (starfsheiti) of the company executive.',
  })
  companyAdminTitle?: string | null

  @ApiString()
  @TrimString()
  @IsEmail()
  companyAdminEmail!: string

  @ApiEnum(GenderEnum)
  companyAdminGender!: GenderEnum

  @ApiString()
  contactName!: string

  @ApiOptionalString({
    nullable: true,
    description: 'Job title (starfsheiti) of the company contact (tengiliður).',
  })
  contactTitle?: string | null

  @ApiString()
  @TrimString()
  @IsEmail()
  contactEmail!: string

  @ApiString({ minLength: 1 })
  @TrimString()
  contactPhone!: string

  @ApiNumber()
  @Min(0)
  averageEmployeeMaleCount!: number

  @ApiNumber()
  @Min(0)
  averageEmployeeFemaleCount!: number

  @ApiNumber()
  @Min(0)
  averageEmployeeNeutralCount!: number

  @ApiEnum(SalaryDataBasisEnum, {
    enumName: 'SalaryDataBasisEnum',
    description:
      'Whether the salary data describes one specific payroll month (`MONTH`) or a twelve-month average (`AVERAGE`). Required — the submittee declares it.',
  })
  salaryDataBasis!: SalaryDataBasisEnum

  @ApiOptionalString({
    nullable: true,
    description:
      'The payroll month the data is based on, as an ISO date (`YYYY-MM-DD`; any day within the month is accepted and normalised to the 1st). Required when `salaryDataBasis` is `MONTH`, ignored (stored as null) for `AVERAGE`. Must name a month that is over — last month at the latest — and no earlier than 36 months ago.',
  })
  salaryDataPeriod?: string | null

  @ApiDto(ParsedReportDto, {
    description:
      'Parsed workbook payload from `POST /reports/excel/import`. Contains the criteria tree, role list, and employee rows.',
  })
  parsed!: ParsedReportDto

  /**
   * One snapshot row per participating company. Multi-company submissions
   * carry the parent on the first row (`parentCompanyId = null`) and each
   * subsidiary as a follow-up row pointing at the parent's `companyId`.
   */
  @ApiDtoArray(CreateReportCompanySnapshotDto)
  @ArrayMinSize(1)
  companies!: CreateReportCompanySnapshotDto[]

  /**
   * All-or-none. When true, the company is acknowledging every detected
   * outlier but deferring the explanations — `outlierGroups` is ignored and no
   * groups are created. The outlier rows are written with `group_id = NULL`
   * and resolved later via the outliers edit endpoint. When false (default),
   * `outlierGroups` must cover every detected outlier exactly once.
   */
  @ApiOptionalBoolean({
    description:
      'When true, defers every outlier explanation on this report. Defaults to false.',
  })
  outliersPostponed?: boolean

  /**
   * Outlier groups the company has defined. Required (non-empty) when the
   * report has detected outliers and is not postponed: the union of each
   * group's `employeeOrdinals` must cover every detected outlier exactly once.
   * Ignored when `outliersPostponed` is true. Omit when no outliers were
   * detected — or, on a channel that passes `postponeUnexplainedOutliers` (see
   * `CreateSalaryOptions`, which is not part of this body), omit to postpone
   * them.
   */
  @ApiOptionalLimitedDtoArray(CreateReportOutlierGroupDto, MAX_OUTLIER_GROUPS)
  outlierGroups?: CreateReportOutlierGroupDto[]
}
