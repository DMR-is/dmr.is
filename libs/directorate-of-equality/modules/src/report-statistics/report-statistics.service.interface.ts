import { BenefitsBreakdownDto } from './dto/benefits-breakdown.dto'
import { GenderWageGapDto } from './dto/gender-wage-gap.dto'
import { SalaryByGenderAndScoreDto } from './dto/salary-by-gender-and-score.dto'

/**
 * `excludeNeutral`: compute every figure as if kynsegin did not exist — the
 * salary PDF, which a company may publish. Never used for a figure that
 * decides anything.
 */
export type StatisticsOptions = { excludeNeutral?: boolean }

export interface IReportStatisticsService {
  getRegularHourlyWageByScoreAll(
    reportId: string,
    options?: StatisticsOptions,
  ): Promise<SalaryByGenderAndScoreDto>

  getRegularHourlyWageByScoreWork(
    reportId: string,
  ): Promise<SalaryByGenderAndScoreDto>

  getRegularHourlyWageGenderWageGap(reportId: string): Promise<GenderWageGapDto>

  getBenefitsBreakdown(
    reportId: string,
    options?: StatisticsOptions,
  ): Promise<BenefitsBreakdownDto>
}

export const IReportStatisticsService = Symbol('IReportStatisticsService')
