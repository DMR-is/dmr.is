import { CompanyDto } from '../../company/dto/company.dto'
import { ReportModel } from '../../report/models/report.model'
import { CreateReportResponseDto } from '../../report-create/dto/create-report-response.dto'
import { CreateDraftDto } from './dto/create-draft.dto'
import { DraftDetailDto } from './dto/draft-detail.dto'
import { UpdateDraftDto } from './dto/update-draft.dto'

export interface IReportDraftService {
  /**
   * Opens a bare report row in `DRAFT` status at "initial contact". Idempotent
   * on the `(provider_type, provider_id)` tuple and emits no audit events.
   */
  createDraft(input: CreateDraftDto): Promise<CreateReportResponseDto>

  /** Company-facing read of an in-progress draft (header + child counts). */
  getDraftDetail(
    providerId: string,
    company: CompanyDto,
  ): Promise<DraftDetailDto>

  /** Patches report-level header fields on a draft (PATCH semantics). */
  updateDraft(
    providerId: string,
    company: CompanyDto,
    input: UpdateDraftDto,
  ): Promise<DraftDetailDto>

  /** Permanently deletes a draft and its entire child tree (hard cascade). */
  deleteDraft(providerId: string, company: CompanyDto): Promise<void>

  /**
   * Bumps the report row's `updated_at` so child-only edits (bulk sync) count
   * as activity against the abandoned-draft reaper.
   */
  touchDraft(reportId: string): Promise<void>

  /**
   * Records that this draft's scoring content came out of an Excel workbook
   * rather than being keyed into the portal UI, and counts as activity (so the
   * workbook-import path does not also need `touchDraft`).
   *
   * Sticky: the flag marks the ORIGIN of the data, so hand-editing rows
   * afterwards through the sync / per-entity endpoints does not clear it.
   */
  markImportedFromExcel(reportId: string): Promise<void>

  /**
   * Hard-deletes every DRAFT untouched since `cutoff` (abandoned-draft reaper,
   * run by the prune cron). Not company-scoped. Returns the count pruned.
   */
  pruneStaleDrafts(cutoff: Date): Promise<number>

  /**
   * Deletes a draft's entire child tree (leaving the report row) — used by the
   * Excel-seed to replace existing content before re-populating.
   */
  clearDraftChildren(reportId: string): Promise<void>

  /**
   * Resolves a DRAFT report owned by the company by its provider tuple, or
   * throws NotFound. The canonical ownership gate the per-entity draft CRUD
   * services (roles, employees, …) share.
   */
  findOwnedDraft(providerId: string, company: CompanyDto): Promise<ReportModel>

  /**
   * `findOwnedDraft`, holding a row lock until the request's transaction ends.
   * For writes that must not overlap: sync, workbook import, submit and
   * delete. Throws
   * Conflict when the draft was submitted while this waited for the lock.
   */
  lockOwnedDraft(providerId: string, company: CompanyDto): Promise<ReportModel>
}

export const IReportDraftService = Symbol('IReportDraftService')
