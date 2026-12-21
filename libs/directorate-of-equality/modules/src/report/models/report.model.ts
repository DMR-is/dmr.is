// Association annotations use a type-only alias — see `src/models.ts`.
import {
  BelongsTo,
  Column,
  DataType,
  ForeignKey,
  HasMany,
  HasOne,
  Scopes,
} from 'sequelize-typescript'

import { MutableModel, MutableTable } from '@dmr.is/shared-models-base'
import { simpleSanitize } from '@dmr.is/utils-shared/html/cleanLegacyHtml'

import { CompanyModel } from '../../company/models/company.model'
import type { CompanyReportModel as CompanyReportModelRef } from '../../company/models/company-report.model'
import { CompanyReportModel } from '../../company/models/company-report.model'
import { DoeModels } from '../../constants'
import { ReportCommentModel } from '../../report-comment/models/report-comment.model'
import { ReportResultModel } from '../../report-result/models/report-result.model'
import { UserModel } from '../../user/models/user.model'
import type { EqualityReportDto } from '../dto/equality-report.dto'
import type { EqualityReportSummaryDto } from '../dto/equality-report-summary.dto'
import type { ReportDto } from '../dto/report.dto'
import { ReportListItemDto } from '../dto/report-list-item.dto'
import { legacyValidUntilToDate } from '../lib/legacy-equality-coverage'
import {
  CommunicationStatusEnum,
  EqualityContentTypeEnum,
  EqualityCoverageSourceEnum,
  GenderEnum,
  ReportProviderEnum,
  ReportStatusEnum,
  ReportTypeEnum,
  SalaryDataBasisEnum,
} from './report.enums'

// Re-export for backwards compatibility — many callers import these enums
// from `report.model.ts` directly. New code should prefer `report.enums.ts`.
export {
  CommunicationStatusEnum,
  EqualityContentTypeEnum,
  EqualityCoverageSourceEnum,
  GenderEnum,
  ReportProviderEnum,
  ReportStatusEnum,
  ReportTypeEnum,
  SalaryDataBasisEnum,
} from './report.enums'

/**
 * The content a read DTO may carry.
 *
 * ⚠️ **PDF content is deliberately withheld here.** The base64 of a 4MB PDF is
 * ~5.5MB of string, and `equalityReportContent` rides along on report detail,
 * draft detail and the linked-equality block of every salary report — so
 * returning it would put multiple megabytes on reads that only ever wanted the
 * metadata. Callers that actually want the bytes fetch them from the dedicated
 * `equality-content/pdf` route, which streams them once.
 *
 * `contentType` tells a reader which case it is in, so an empty `content` is
 * never ambiguous between "PDF, ask elsewhere" and "nothing submitted yet".
 */
const equalityContentForRead = (model: ReportModel): string | null =>
  model.equalityReportContentType === EqualityContentTypeEnum.PDF
    ? null
    : model.equalityReportContent

type ReportAttributes = {
  type: ReportTypeEnum
  status: ReportStatusEnum
  communicationStatus: CommunicationStatusEnum

  companyAdminName: string | null
  companyAdminTitle: string | null
  companyAdminEmail: string | null
  companyAdminGender: GenderEnum | null

  contactName: string | null
  contactTitle: string | null
  companyNationalId: string | null
  contactEmail: string | null
  contactPhone: string | null

  averageEmployeeMaleCount: number | null
  averageEmployeeFemaleCount: number | null
  averageEmployeeNeutralCount: number | null

  salaryDataBasis: SalaryDataBasisEnum | null
  salaryDataPeriod: string | null

  providerType: ReportProviderEnum | null
  providerId: string | null
  partnerClientId: string | null
  importedFromExcel: boolean
  identifier: string | null

  equalityReportId: string | null
  equalitySource: EqualityCoverageSourceEnum
  equalityLegacyValidUntil: string | null
  reviewerUserId: string | null

  approvedAt: Date | null
  validUntil: Date | null
  correctionDeadline: Date | null
  equalityReportContent: string | null
  equalityReportContentType: EqualityContentTypeEnum
  equalityReportContentFilename: string | null
  equalityReportPdfKey: string | null
}

type ReportCreateAttributes = {
  type: ReportTypeEnum
  status?: ReportStatusEnum
  communicationStatus?: CommunicationStatusEnum

  companyAdminName?: string | null
  companyAdminTitle?: string | null
  companyAdminEmail?: string | null
  companyAdminGender?: GenderEnum | null

  contactName?: string | null
  contactTitle?: string | null
  companyNationalId?: string | null
  contactEmail?: string | null
  contactPhone?: string | null

  averageEmployeeMaleCount?: number | null
  averageEmployeeFemaleCount?: number | null
  averageEmployeeNeutralCount?: number | null

  salaryDataBasis?: SalaryDataBasisEnum | null
  salaryDataPeriod?: string | null

  providerType?: ReportProviderEnum | null
  providerId?: string | null
  partnerClientId?: string | null
  importedFromExcel?: boolean
  identifier?: string | null

  equalityReportId?: string | null
  equalitySource?: EqualityCoverageSourceEnum
  equalityLegacyValidUntil?: string | null
  reviewerUserId?: string | null

  approvedAt?: Date | null
  validUntil?: Date | null
  correctionDeadline?: Date | null
  equalityReportContent?: string | null
  equalityReportContentType?: EqualityContentTypeEnum
  equalityReportContentFilename?: string | null
  equalityReportPdfKey?: string | null
}

/**
 * Sequelize scopes bundle the include shapes for common read patterns.
 * Filters / sort / pagination stay on the caller — those are dynamic per
 * request — but the relation graph is the same every time, so it lives
 * here.
 *
 * - `listview`: trimmed relations for the admin list table — company
 *   snapshot (drives the name/kennitala columns) and reviewer.
 * - `detailed`: everything the detail screen needs — same includes as
 *   listview plus comments, newest-first, not paranoid-deleted.
 * - `forCompany(companyId)`: the company-detail reports tab — reports that
 *   include this specific company, joined on its OWN snapshot row.
 */
@Scopes(() => ({
  listview: {
    include: [
      // Parent snapshot only — a multi-company report has one `company_report`
      // row per company (parent + subsidiaries). Without the parent filter the
      // join multiplies report rows (one per subsidiary), surfacing the same
      // report multiple times in the list.
      {
        model: CompanyReportModel,
        as: 'companyReport',
        required: false,
        where: { parentCompanyId: null },
        include: [{ model: CompanyModel, as: 'company', required: false }],
      },
      { model: UserModel, as: 'reviewer', required: false },
    ],
  },
  detailed: {
    include: [
      // Parent snapshot only — see listview note. The detail view loads
      // subsidiaries separately via `loadSubsidiaries`.
      {
        model: CompanyReportModel,
        as: 'companyReport',
        required: true,
        where: { parentCompanyId: null },
        include: [{ model: CompanyModel, as: 'company', required: false }],
      },
      { model: UserModel, as: 'reviewer', required: false },
      {
        model: ReportCommentModel,
        as: 'comments',
        required: false,
        separate: true,
        order: [['createdAt', 'DESC']],
        include: [{ model: UserModel, as: 'author', required: false }],
      },
      // Salary-only aggregate — null for equality reports. Per-role
      // breakdown + employee outliers are loaded via separate queries
      // in the service (keyed off `result.id` and `report.id`) to avoid
      // modifying the report-result / report-employee modules owned by
      // teammates.
      { model: ReportResultModel, as: 'result', required: false },
    ],
  },
  // Company-scoped list for the company-detail reports tab. Joins the
  // company's OWN `company_report` row — the parent submission when the
  // company filed on its own behalf (`parentCompanyId` null), or the
  // subsidiary row when it was included on a parent's group submission
  // (`parentCompanyId` set). Filtering the join to one company means at most
  // one snapshot matches per report, so each report appears once WITHOUT the
  // parent-only pinning `listview` needs — that pin exists only because the
  // unfiltered list join would otherwise multiply a group report into one row
  // per company. `fromModelToListItem` reads `companyReport.name` etc, so the
  // `company` include is kept for the fines/quarantine flags.
  forCompany: (companyId: string) => ({
    include: [
      {
        model: CompanyReportModel,
        as: 'companyReport',
        required: true,
        where: { companyId },
        include: [{ model: CompanyModel, as: 'company', required: false }],
      },
      { model: UserModel, as: 'reviewer', required: false },
    ],
  }),
}))
@MutableTable({ tableName: DoeModels.REPORT })
export class ReportModel extends MutableModel<
  ReportAttributes,
  ReportCreateAttributes
> {
  @Column({
    type: DataType.ENUM(...Object.values(ReportTypeEnum)),
    allowNull: false,
  })
  type!: ReportTypeEnum

  @Column({
    type: DataType.ENUM(...Object.values(ReportStatusEnum)),
    allowNull: false,
    defaultValue: ReportStatusEnum.DRAFT,
  })
  status!: ReportStatusEnum

  @Column({
    type: DataType.ENUM(...Object.values(CommunicationStatusEnum)),
    allowNull: false,
    defaultValue: CommunicationStatusEnum.NOT_STARTED,
    field: 'communication_status',
  })
  communicationStatus!: CommunicationStatusEnum

  @Column({ type: DataType.TEXT, allowNull: true, field: 'company_admin_name' })
  companyAdminName!: string | null

  @Column({
    type: DataType.TEXT,
    allowNull: true,
    field: 'company_admin_title',
  })
  companyAdminTitle!: string | null

  @Column({
    type: DataType.TEXT,
    allowNull: true,
    field: 'company_admin_email',
  })
  companyAdminEmail!: string | null

  @Column({
    type: DataType.ENUM(...Object.values(GenderEnum)),
    allowNull: true,
    field: 'company_admin_gender',
  })
  companyAdminGender!: GenderEnum | null

  @Column({ type: DataType.TEXT, allowNull: true, field: 'contact_name' })
  contactName!: string | null

  @Column({ type: DataType.TEXT, allowNull: true, field: 'contact_title' })
  contactTitle!: string | null

  @Column({
    type: DataType.TEXT,
    allowNull: true,
    field: 'company_national_id',
  })
  companyNationalId!: string | null

  @Column({ type: DataType.TEXT, allowNull: true, field: 'contact_email' })
  contactEmail!: string | null

  @Column({ type: DataType.TEXT, allowNull: true, field: 'contact_phone' })
  contactPhone!: string | null

  @Column({
    type: DataType.DECIMAL(10, 2),
    allowNull: true,
    field: 'average_employee_male_count',
    get() {
      const value = this.getDataValue('averageEmployeeMaleCount')
      return value !== null && value !== undefined
        ? parseFloat(value as unknown as string)
        : null
    },
  })
  averageEmployeeMaleCount!: number | null

  @Column({
    type: DataType.DECIMAL(10, 2),
    allowNull: true,
    field: 'average_employee_female_count',
    get() {
      const value = this.getDataValue('averageEmployeeFemaleCount')
      return value !== null && value !== undefined
        ? parseFloat(value as unknown as string)
        : null
    },
  })
  averageEmployeeFemaleCount!: number | null

  @Column({
    type: DataType.DECIMAL(10, 2),
    allowNull: true,
    field: 'average_employee_neutral_count',
    get() {
      const value = this.getDataValue('averageEmployeeNeutralCount')
      return value !== null && value !== undefined
        ? parseFloat(value as unknown as string)
        : null
    },
  })
  averageEmployeeNeutralCount!: number | null

  /**
   * Salary-only. Whether the submitted figures describe one specific payroll
   * month or a twelve-month average. Declared by the submittee and mandatory on
   * a submitted salary report — nullable here because equality reports carry no
   * salary data, a draft is filled in field by field, and pre-existing reports
   * predate the field.
   */
  @Column({
    type: DataType.ENUM(...Object.values(SalaryDataBasisEnum)),
    allowNull: true,
    field: 'salary_data_basis',
  })
  salaryDataBasis!: SalaryDataBasisEnum | null

  /**
   * The payroll month the data is based on, as `YYYY-MM-01` — the value has
   * month precision, so it is always stored on the 1st (DB CHECK constraint).
   * Set when `salaryDataBasis` is MONTH, null for AVERAGE.
   */
  @Column({
    type: DataType.DATEONLY,
    allowNull: true,
    field: 'salary_data_period',
  })
  salaryDataPeriod!: string | null

  @Column({
    type: DataType.ENUM(...Object.values(ReportProviderEnum)),
    allowNull: true,
    field: 'provider_type',
  })
  providerType!: ReportProviderEnum | null

  @Column({ type: DataType.TEXT, allowNull: true, field: 'provider_id' })
  providerId!: string | null

  /**
   * The vendor client whose credential filed this report, when one did.
   * `providerType` / `providerId` record the channel and the caller's own id
   * but nothing names the firm, and "who actually submitted this" is the audit
   * question. Null for every report not filed under a client key — including
   * all reports that predate the column, since it cannot be backfilled.
   */
  @Column({ type: DataType.UUID, allowNull: true, field: 'partner_client_id' })
  partnerClientId!: string | null

  @Column({
    type: DataType.BOOLEAN,
    allowNull: false,
    defaultValue: false,
    field: 'imported_from_excel',
  })
  importedFromExcel!: boolean

  @Column({ type: DataType.TEXT, allowNull: true })
  identifier!: string | null

  @ForeignKey(() => ReportModel)
  @Column({ type: DataType.UUID, allowNull: true, field: 'equality_report_id' })
  equalityReportId!: string | null

  /**
   * What met the equality obligation this salary report was audited against.
   * REPORT on every equality report and on every salary report that links one;
   * LEGACY when the company was covered by an unexpired certificate from the
   * retired register, which mints no `report` row to link; EXEMPT when nothing
   * covered the company and its sector (sveitarfélag) may file without
   * coverage. See the CHECKs in m-20260916 and m-20261015 — the three columns
   * are constrained together.
   */
  @Column({
    type: DataType.TEXT,
    allowNull: false,
    defaultValue: EqualityCoverageSourceEnum.REPORT,
    field: 'equality_source',
  })
  equalitySource!: EqualityCoverageSourceEnum

  /**
   * The legacy certificate's stated expiry, snapshotted at filing. Non-null
   * exactly when `equalitySource` is LEGACY.
   *
   * `DATEONLY`, so it reads back as the `YYYY-MM-DD` the sheet stated rather
   * than a timestamp in whatever zone the process runs in — the same choice
   * `LegacyReportModel` makes for the column this is copied from, and the
   * reason the coverage test is `>= CURRENT_DATE` rather than `> NOW()`.
   */
  @Column({
    type: DataType.DATEONLY,
    allowNull: true,
    field: 'equality_legacy_valid_until',
  })
  equalityLegacyValidUntil!: string | null

  @ForeignKey(() => UserModel)
  @Column({ type: DataType.UUID, allowNull: true, field: 'reviewer_user_id' })
  reviewerUserId!: string | null

  @Column({ type: DataType.DATE, allowNull: true, field: 'approved_at' })
  approvedAt!: Date | null

  @Column({ type: DataType.DATE, allowNull: true, field: 'valid_until' })
  validUntil!: Date | null

  @Column({
    type: DataType.DATE,
    allowNull: true,
    field: 'correction_deadline',
  })
  correctionDeadline!: Date | null

  @Column({
    type: DataType.TEXT,
    allowNull: true,
    field: 'equality_report_content',
  })
  equalityReportContent!: string | null

  /**
   * How to read `equalityReportContent` — rich text, or a base64 PDF stored
   * verbatim. Never null: every pre-existing report is HTML and the column
   * defaults accordingly, so readers can switch on this without a null case.
   */
  @Column({
    type: DataType.TEXT,
    allowNull: false,
    defaultValue: EqualityContentTypeEnum.HTML,
    field: 'equality_report_content_type',
  })
  equalityReportContentType!: EqualityContentTypeEnum

  /** Name of the uploaded PDF. Non-null exactly when the type is PDF. */
  @Column({
    type: DataType.TEXT,
    allowNull: true,
    field: 'equality_report_content_filename',
  })
  equalityReportContentFilename!: string | null

  /**
   * The staged upload key that delivered the current plan PDF, or null when it
   * arrived any other way. Lets a resend of that key after a lost response be
   * answered as a success instead of a missing-object error. Written only
   * through `resolveEqualityContent`, which resets it on every other plan write.
   */
  @Column({
    type: DataType.TEXT,
    allowNull: true,
    field: 'equality_report_pdf_key',
  })
  equalityReportPdfKey!: string | null

  @BelongsTo(() => ReportModel, {
    foreignKey: 'equalityReportId',
    as: 'equalityReport',
  })
  equalityReport?: ReportModel | null

  @BelongsTo(() => UserModel, { foreignKey: 'reviewerUserId', as: 'reviewer' })
  reviewer?: UserModel | null

  // One-to-one snapshot of company info taken when the report is created.
  // Declared HasOne because the immutable snapshot is created once per report.
  @HasOne(() => CompanyReportModel, {
    foreignKey: 'reportId',
    as: 'companyReport',
  })
  companyReport?: CompanyReportModelRef

  @HasMany(() => ReportCommentModel, { foreignKey: 'reportId', as: 'comments' })
  comments?: ReportCommentModel[]

  @HasOne(() => ReportResultModel, { foreignKey: 'reportId', as: 'result' })
  result?: ReportResultModel | null

  /**
   * Slim, applicant-facing view of an equality report.
   *
   * `clientProviderId` is passed in rather than read off the model, because
   * which handle a caller may see is a property of the CHANNEL it is calling
   * on, not of the row: island.is quotes the application UUID verbatim, the
   * partner API quotes its own id out of a namespaced stored value, and a
   * report from a foreign channel exposes no handle at all. Resolve it with
   * `ReportProviderChannel.toClientProviderId` — the inverse of the same
   * channel's `buildProviderId`.
   *
   * This used to gate on `providerType === ISLAND_IS` here, which made the
   * handle unconditionally null on every partner-filed report and left a vendor
   * unable to correlate the active equality report with its own submission.
   */
  static toEqualitySummary(
    model: ReportModel,
    clientProviderId: string | null,
  ): EqualityReportSummaryDto {
    return {
      source: EqualityCoverageSourceEnum.REPORT,
      id: model.id,
      identifier: model.identifier,
      providerId: clientProviderId,
      approvedAt: model.approvedAt,
      validUntil: model.validUntil,
    }
  }

  static fromModel(model: ReportModel): ReportDto {
    return {
      id: model.id,
      type: model.type,
      status: model.status,
      communicationStatus: model.communicationStatus,
      companyAdminName: model.companyAdminName,
      companyAdminTitle: model.companyAdminTitle,
      companyAdminEmail: model.companyAdminEmail,
      companyAdminGender: model.companyAdminGender,
      contactName: model.contactName,
      contactTitle: model.contactTitle,
      companyNationalId: model.companyNationalId,
      contactEmail: model.contactEmail,
      contactPhone: model.contactPhone,
      averageEmployeeMaleCount: model.averageEmployeeMaleCount,
      averageEmployeeFemaleCount: model.averageEmployeeFemaleCount,
      averageEmployeeNeutralCount: model.averageEmployeeNeutralCount,
      salaryDataBasis: model.salaryDataBasis,
      salaryDataPeriod: model.salaryDataPeriod,
      providerType: model.providerType,
      providerId: model.providerId,
      importedFromExcel: model.importedFromExcel,
      identifier: model.identifier,
      outliersPostponed:
        model.type === ReportTypeEnum.SALARY
          ? model.status === ReportStatusEnum.POSTPONED
          : null,
      equalityReportId: model.equalityReportId,
      equalitySource: model.equalitySource,
      // Widened from the stored calendar day to the end of it, so the admin UI
      // and the portal render the same instant for the same certificate — see
      // `legacyValidUntilToDate` for why midnight would be wrong.
      equalityLegacyValidUntil: model.equalityLegacyValidUntil
        ? legacyValidUntilToDate(model.equalityLegacyValidUntil)
        : null,
      reviewerUserId: model.reviewerUserId,
      approvedAt: model.approvedAt,
      validUntil: model.validUntil,
      correctionDeadline: model.correctionDeadline,
      equalityReportContent: equalityContentForRead(model),
      equalityReportContentType: model.equalityReportContentType,
      equalityReportContentFilename: model.equalityReportContentFilename,
      reviewer:
        model.reviewer === undefined
          ? undefined
          : model.reviewer === null
            ? null
            : UserModel.fromModel(model.reviewer),
      createdAt: model.createdAt,
    }
  }

  /**
   * Project this report's fields into the `EqualityReportDto` shape — the
   * uniform equality-content block every detail view carries. Used in two
   * places by the service:
   *
   * - Equality-type reports → project themselves (self-reference, cheap).
   * - Salary-type reports   → project the *linked* equality report loaded
   *                           via `equalityReportId`.
   *
   * Kept as a static on the model so it lives next to `fromModel` — it IS
   * a DTO projection, just a different shape, and follows the same pattern.
   *
   * ⚠️ **`content` is sanitised here, and this is the choke point.**
   * `equality_report_content` is applicant-supplied HTML stored verbatim —
   * `ApiHTML` only base64-decodes it, and no write path cleans it — so the
   * column must be treated as untrusted on the way out. Every admin-facing
   * consumer of the narrative goes through this one projection:
   *
   * - `EqualityReportTab` hands it to `HTMLReadOnly`, which renders it with
   *   `innerHTML`. `<script>` does not execute from `innerHTML`, but an
   *   `onerror`/`onload` handler does, and it would run in a Jafnréttisstofa
   *   reviewer's session with their `/api/trpc` rights (approve/deny, daily
   *   fines, every company's data). `HTMLReadOnly` sanitises again as a second
   *   line of defence.
   * - `report-pdf` renders it into headless Chromium.
   *
   * Sanitising the projection rather than each consumer means a new one cannot
   * miss it, and it covers the rows already written. The PDF template
   * sanitises again as a last line of defence; `simpleSanitize` is idempotent,
   * so that costs nothing.
   *
   * This is a READ projection only — nothing here writes back — so the stored
   * original is left untouched.
   */
  static fromModelToEqualityReport(model: ReportModel): EqualityReportDto {
    /*
     * ⚠️ **Withheld BEFORE sanitising, and the order matters.** For a
     * PDF-backed report this column holds base64, not markup —
     * `simpleSanitize` would treat it as HTML and mangle it into something
     * that is neither. `equalityContentForRead` returns null for those, so
     * only real HTML ever reaches the sanitiser.
     */
    const content = equalityContentForRead(model)

    return {
      id: model.id,
      identifier: model.identifier,
      status: model.status,
      content: content ? simpleSanitize(content) : content,
      contentType: model.equalityReportContentType,
      contentFilename: model.equalityReportContentFilename,
      approvedAt: model.approvedAt,
      validUntil: model.validUntil,
      correctionDeadline: model.correctionDeadline,
    }
  }

  static fromModelToListItem(
    model: ReportModel,
    includesImprovementPlan = false,
  ): ReportListItemDto {
    return {
      id: model.id,
      identifier: model.identifier,
      type: model.type,
      status: model.status,
      communicationStatus: model.communicationStatus,
      companyName: model.companyReport?.name ?? null,
      companyNationalId: model.companyReport?.nationalId ?? null,
      companyIsatCategory: model.companyReport?.isatCategory ?? null,
      companyEmployeeCountCategory:
        model.companyReport?.employeeCountCategory ?? null,
      companyAdminName: model.companyAdminName,
      companyAdminTitle: model.companyAdminTitle,
      companyAdminEmail: model.companyAdminEmail,
      companyAdminGender: model.companyAdminGender,
      reviewer: model.reviewer ? UserModel.fromModel(model.reviewer) : null,
      companyFinesStarted: model.companyReport?.company?.finesStarted ?? false,
      companyQuarantined: model.companyReport?.company?.quarantined ?? false,
      includesImprovementPlan,
      createdAt: model.createdAt,
      correctionDeadline: model.correctionDeadline,
      validUntil: model.validUntil,
    }
  }

  fromModelToEqualityReport(): EqualityReportDto {
    return ReportModel.fromModelToEqualityReport(this)
  }

  fromModelToListItem(includesImprovementPlan = false): ReportListItemDto {
    return ReportModel.fromModelToListItem(this, includesImprovementPlan)
  }

  fromModel(): ReportDto {
    return ReportModel.fromModel(this)
  }
}
