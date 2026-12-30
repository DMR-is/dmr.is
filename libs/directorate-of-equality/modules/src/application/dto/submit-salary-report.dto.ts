import { ArrayMaxSize, IsEmail, Min } from 'class-validator'

import {
  ApiBoolean,
  ApiDto,
  ApiEnum,
  ApiNumber,
  ApiOptionalBoolean,
  ApiOptionalDtoArray,
  ApiOptionalString,
  ApiOptionalUUID,
  ApiProviderId,
  ApiString,
} from '@dmr.is/decorators'

import { MAX_OUTLIER_GROUPS } from '../../constants'
import { ApiOptionalLimitedDtoArray } from '../../limited-dto-array.decorator'
import { TrimString } from '../../report/lib/trim-string'
import {
  GenderEnum,
  SalaryDataBasisEnum,
} from '../../report/models/report.enums'
import { CreateReportOutlierGroupDto } from '../../report-create/dto/create-report.dto'
import { ParsedReportDto } from '../../report-excel/dto/parsed-report.dto'
import {
  MAX_SUBSIDIARIES,
  SubmitReportCompanyDto,
  SubmitReportSubsidiaryDto,
} from './submit-report-company.dto'

/**
 * The report identifier is not supplied: it is a meaningless pseudonymous
 * handle, minted server-side at creation and returned on the report reads.
 *
 * `identifier` was accepted here until #1406, and a caller still sending one is
 * silently ignored rather than rejected — see db/README.md → "Report identifier"
 * for the island.is client change that pairs with its removal.
 */
export class SubmitSalaryReportDto {
  /**
   * Optional since legacy coverage became fileable. A company whose equality
   * plan exists only on the Directorate's retired register has no report id to
   * send — `GET reports/equality/active` answers `source: LEGACY` with a null
   * `id` for exactly those companies — and requiring the field left them unable
   * to submit at all. Omit it and the server resolves the same filing basis the
   * eligibility route reported — coverage, or EXEMPT for an uncovered
   * sveitarfélag — which is also what the partner API does on every
   * submission.
   */
  @ApiOptionalUUID({
    // `nullable`, not just optional, and for a concrete reason: the value comes
    // straight off `GET reports/equality/active`, whose `id` is null on LEGACY
    // coverage. A client that forwards that null unchanged — the obvious thing
    // to write — must not be sending something the published contract forbids.
    // `IsOptional()` already skips null at runtime, so this documents what the
    // server has always accepted rather than widening it.
    nullable: true,
    description:
      'FK to the approved EQUALITY report this salary was audited against. Send null, or omit it, when `GET reports/equality/active` answered `source: LEGACY` (there is no id to send), or when it answered 404 — or to have the server resolve the company’s filing basis itself, the same answer `GET reports/salary/eligibility` gives. That answer can be yes where `GET reports/equality/active` 404s: a company whose sector is SVEITARFELAG may file with no equality coverage, so do not refuse a salary submission on that 404.',
  })
  equalityReportId?: string | null

  @ApiBoolean()
  importedFromExcel!: boolean

  // Shared, because the rule and its rationale belong in one place and the
  // rationale is subtler than it looks — see `ApiProviderId`, which also
  // trims, since this value is an idempotency key.
  @ApiProviderId()
  providerId!: string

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
      'Whether the salary data describes one specific payroll month (`MONTH`) or a twelve-month average (`AVERAGE`). The submittee must declare one.',
  })
  salaryDataBasis!: SalaryDataBasisEnum

  @ApiOptionalString({
    nullable: true,
    description:
      'The payroll month the data is based on, as an ISO date (`YYYY-MM-DD`; any day within the month is accepted and normalised to the 1st). Required when `salaryDataBasis` is `MONTH`. Must name a month that is over — last month at the latest — and no earlier than 36 months ago. When the basis is `AVERAGE` there is no single month to name: island.is clears any value sent, and the partner API refuses it with a 400 — so do not send one.',
  })
  salaryDataPeriod?: string | null

  @ApiDto(ParsedReportDto, {
    description:
      'Parsed workbook payload from `POST /reports/excel/import`. Contains the criteria tree, role list, and employee rows.',
  })
  parsed!: ParsedReportDto

  @ApiDto(SubmitReportCompanyDto)
  company!: SubmitReportCompanyDto

  @ApiOptionalDtoArray(SubmitReportSubsidiaryDto, {
    maxItems: MAX_SUBSIDIARIES,
  })
  @ArrayMaxSize(MAX_SUBSIDIARIES)
  subsidiaries?: SubmitReportSubsidiaryDto[]

  @ApiOptionalBoolean({
    description:
      'When true, defers every outlier explanation on this report. Defaults to false. All-or-none — postponement applies to the whole report, not individual rows.',
  })
  outliersPostponed?: boolean

  @ApiOptionalLimitedDtoArray(CreateReportOutlierGroupDto, MAX_OUTLIER_GROUPS)
  outlierGroups?: CreateReportOutlierGroupDto[]
}
