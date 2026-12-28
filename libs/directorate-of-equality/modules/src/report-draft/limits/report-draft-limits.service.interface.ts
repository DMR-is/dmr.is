import { ReportModel } from '../../report/models/report.model'
import { ReportCriterionTypeEnum } from '../../report-criterion/models/report-criterion.model'

/** How much a draft holds. */
export interface DraftSize {
  criteria: {
    id: string
    title: string
    type: ReportCriterionTypeEnum
    subCriteria: { length: number }
  }[]
  stepsBySubCriterion: Map<string, number>
  roles: number
  employees: number
  outlierGroups: number
}

export interface IReportDraftLimitsService {
  measure(report: ReportModel): Promise<DraftSize>

  /**
   * Throws 400 when the draft is over a limit and has grown there since
   * `before`. A batch that leaves a count as it was, or lowers it, passes.
   */
  assertWithinLimits(report: ReportModel, before: DraftSize): Promise<void>
}

export const IReportDraftLimitsService = Symbol('IReportDraftLimitsService')
