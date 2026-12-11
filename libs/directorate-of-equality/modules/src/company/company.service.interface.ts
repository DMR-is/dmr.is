import { CompanyDto } from './dto/company.dto'
import { CompanyRskPreviewDto } from './dto/company-rsk-preview.dto'
import { CompanyTimelineItemDto } from './dto/company-timeline-item.dto'
import { CreateCompanyInput } from './dto/create-company-input.dto'
import { GetCompaniesQueryDto } from './dto/get-companies-query.dto'
import { GetCompaniesResponseDto } from './dto/get-companies-response.dto'
import { IsatCategoryDto } from './dto/isat-category.dto'
import { IsatSectionDto } from './dto/isat-section.dto'
import { LegacyReportDto } from './dto/legacy-report.dto'
import { SearchIsatCategoriesQueryDto } from './dto/search-isat-categories-query.dto'
import { SubsidiaryReportSnapshotLookup } from './dto/subsidiary-report-snapshot-lookup.dto'
import { SubsidiaryReportSnapshotSourceDto } from './dto/subsidiary-report-snapshot-source.dto'
import { UpdateCompanyDueDateDto } from './dto/update-company-due-date.dto'
import { UpdateCompanyEmailDto } from './dto/update-company-email.dto'
import { UpdateCompanyFinesDto } from './dto/update-company-fines.dto'
import { UpdateCompanyQuarantineDto } from './dto/update-company-quarantine.dto'
import { UpdateCompanySectorDto } from './dto/update-company-sector.dto'
import { UpdateCompanyStatusDto } from './dto/update-company-status.dto'

export {
  CreateCompanyInput,
  GetCompaniesQueryDto,
  GetCompaniesResponseDto,
  SubsidiaryReportSnapshotLookup,
  SubsidiaryReportSnapshotSourceDto,
}

/**
 * The minimum a company contributes to an outbound mailing: who it is, where to
 * write, and whether it may be written to at all.
 *
 * `quarantined` is carried rather than filtered out here, so the caller can say
 * a company was excluded and why — a list that silently shrinks cannot be
 * checked against the count the admin saw.
 */
export type CompanyMailRecipient = {
  id: string
  name: string
  /**
   * Read only to test whether the island.is mailbox is open for the company.
   * Never returned to a client.
   */
  nationalId: string
  email: string | null
  quarantined: boolean
}

export interface ICompanyService {
  getAll(query: GetCompaniesQueryDto): Promise<GetCompaniesResponseDto>

  /**
   * Every company matching `filter`, unpaged, as mail recipients.
   *
   * Runs the `where`/`include` the company list runs, except that a search
   * (`q`) does not lift the default hides, so a search cannot mail companies
   * the filter would otherwise leave out.
   */
  findMailRecipientsByFilter(
    filter: GetCompaniesQueryDto,
  ): Promise<CompanyMailRecipient[]>

  /**
   * Every company the register list shows for `filter`, unpaged — a search
   * lifts the default hides exactly as it does on the list. What the message
   * modal pre-selects, so the companies the admin sees are the ones she sends
   * to.
   */
  findMailCandidatesByFilter(
    filter: GetCompaniesQueryDto,
  ): Promise<CompanyMailRecipient[]>

  /**
   * Every company matching `filter`, unpaged, as full DTOs — the data export.
   *
   * Same contract as `findMailRecipientsByFilter` above and for the same
   * reason: an export that silently stopped at page one would be indis-
   * tinguishable from a complete one once it is a file on someone's desk.
   * Paging params on `filter` are ignored.
   */
  findAllByFilter(filter: GetCompaniesQueryDto): Promise<CompanyDto[]>

  /**
   * The named companies as mail recipients. Ids that match nothing are simply
   * absent from the result — the caller compares counts and decides whether a
   * missing company is an error.
   */
  findMailRecipientsByIds(ids: string[]): Promise<CompanyMailRecipient[]>
  getById(id: string): Promise<CompanyDto>
  getByNationalId(nationalId: string): Promise<CompanyDto>
  getOrCreateByNationalId(
    nationalId: string,
    fallbackName?: string,
  ): Promise<CompanyDto>
  getRskCompanyPreview(nationalId: string): Promise<CompanyRskPreviewDto>
  create(input: CreateCompanyInput): Promise<CompanyDto>
  getOrCreateSubsidiaryReportSnapshotSource(
    input: SubsidiaryReportSnapshotLookup,
  ): Promise<SubsidiaryReportSnapshotSourceDto>
  /**
   * Refuses a filed company snapshot whose `isatCategory` or `postcode` does
   * not lead with a code in our reference tables. Lenient about how the code is
   * written — see `snapshot-codes.ts`.
   */
  assertKnownSnapshotCodes(input: {
    isatCategory: string
    postcode: string
  }): Promise<void>
  updateStatus(
    id: string,
    dto: UpdateCompanyStatusDto,
    actorUserId: string,
  ): Promise<CompanyDto>
  updateEmail(
    id: string,
    dto: UpdateCompanyEmailDto,
    actorUserId: string,
  ): Promise<CompanyDto>
  updateFines(
    id: string,
    dto: UpdateCompanyFinesDto,
    actorUserId: string,
  ): Promise<CompanyDto>
  updateQuarantine(
    id: string,
    dto: UpdateCompanyQuarantineDto,
    actorUserId: string,
  ): Promise<CompanyDto>
  updateDueDate(
    id: string,
    dto: UpdateCompanyDueDateDto,
    actorUserId: string,
  ): Promise<CompanyDto>
  getTimeline(id: string): Promise<CompanyTimelineItemDto[]>
  getLegacyReports(id: string): Promise<LegacyReportDto[]>
  searchIsatCategories(
    query: SearchIsatCategoriesQueryDto,
  ): Promise<IsatCategoryDto[]>
  listIsatSections(): Promise<IsatSectionDto[]>
  updateSector(
    id: string,
    dto: UpdateCompanySectorDto,
    actorUserId: string,
  ): Promise<CompanyDto>
}

export const ICompanyService = Symbol('ICompanyService')
