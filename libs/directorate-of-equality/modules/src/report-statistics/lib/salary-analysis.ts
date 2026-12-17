import {
  assertParsedPayloadValid,
  computeEmployeeScores,
} from '../../report/lib/employee-scores'
import {
  computeSalaryAnalysisCore,
  toSalaryChartPoints,
} from '../../report/lib/salary-analysis-core'
import { type WageGapEmployeeInput } from '../../report/lib/wage-gap-decomposition'
import {
  parsedPayComponents,
  parsedRegularHourlyWage,
} from '../../report-employee/models/report-employee.model'
import { ParsedReportDto } from '../../report-excel/dto/parsed-report.dto'
import { SalaryAnalysisResponseDto } from '../dto/salary-analysis.response.dto'
import { computeBenefitsBreakdown } from './benefits-breakdown'
import {
  buildChartFromEmployeePoints,
  type EmployeeDataPoint,
} from './build-chart'
import { toMinimumSetDtos } from './minimum-set'
import { computePayDispersion } from './pay-dispersion'
import { computePayDispersionWithoutNeutral } from './pay-dispersion-without-neutral'

/**
 * Runs the salary analysis over a parsed workbook payload, WITHOUT persisting
 * anything. Pure function — the caller supplies the already-resolved benchmark
 * percent (read from config). Shared by the applicant portal preview and the
 * admin create-flow preview so both agree with the submit endpoint (all paths
 * funnel through the canonical `computeEmployeeScores` +
 * `computeWageGapDecomposition`).
 *
 * One decomposition drives everything returned here: the two gap figures, and
 * the lágmarksmengi that the úrbótaáætlun is built from. There is no separate
 * per-employee outlier rule any more — see `selectMinimumSet`.
 *
 * ⚠️ This file used to re-export `SALARY_DIFFERENCE_THRESHOLD_CONFIG_KEY` for
 * the outlier-detection callers that imported it from here. Those callers are
 * gone with the band, and the key now has one home in
 * `config/config.constants.ts` — reach for it there, or for a validated read,
 * `readNumericConfig` in `config/lib/numeric-config.ts`.
 */
export function analyzeSalaryPayload(
  parsed: ParsedReportDto,
  benchmarkPercent: number,
): SalaryAnalysisResponseDto {
  // 1. Validate the payload whole — structure and cross-field semantics — and
  //    capture the step-score lookup map. The preview is a channel boundary,
  //    and it answers with the same rules the submission enforces, so a
  //    payload that previews clean cannot be refused at submit.
  const stepScoreByKey = assertParsedPayloadValid(parsed)

  // 2. Compute per-employee total scores using the same dedup'd Set logic the
  //    submit endpoint uses, so preview and submit agree on score.
  const employeeScores = computeEmployeeScores(parsed, stepScoreByKey)

  // 3. Pair each parsed employee with its score and its reglulegt tímakaup.
  //    Derived ONCE — the chart and the decomposition both read it, and deriving
  //    it twice is how two figures on one screen start disagreeing.
  const employees: WageGapEmployeeInput[] = parsed.employees.map(
    (employee, index) => ({
      ordinal: employee.ordinal,
      score: employeeScores[index],
      gender: employee.gender,
      // Quantized to storage precision, so the previewed figures are the ones
      // `report_result` will freeze at submit rather than merely close to them.
      hourlyWage: parsedRegularHourlyWage(employee),
    }),
  )

  // 4. The decomposition. Rounded with the persistence defaults, so the
  //    previewed leiðréttur launamunur is byte-for-byte the figure
  //    `report_result` will freeze at submit — same rounding, same benchmark,
  //    same cohort.
  //    The men vs kynsegin comparison and the ábendingar basis come from the
  //    same call, so a preview can never disagree with the frozen result.
  const core = computeSalaryAnalysisCore({ employees, benchmarkPercent })
  const wageGapDecomposition = core.decomposition

  // 5. The chart, from the same rows. Descriptive only — no tolerance band,
  //    because no per-employee band decides anything now.
  const chartPoints: EmployeeDataPoint[] = employees.map((employee) => ({
    score: employee.score,
    regularHourlyWage: employee.hourlyWage,
    gender: employee.gender,
  }))

  // Starf per ordinal, so the úrbótaáætlun table can render it without joining
  // the roles list client-side. The parsed payload already denormalises the
  // title onto each employee row, so no lookup through `parsed.roles` is needed.
  const roleTitleByOrdinal = new Map<number, string | null>(
    parsed.employees.map((employee) => [employee.ordinal, employee.roleTitle]),
  )

  const salaryChartPoints = toSalaryChartPoints(core.payDispersionBasis)

  return {
    outliers: toMinimumSetDtos(wageGapDecomposition, roleTitleByOrdinal),
    regularHourlyWageByScoreAll: buildChartFromEmployeePoints(chartPoints),
    wageGapDecomposition,
    neutralComparison: core.neutralComparison,
    chartPoints: salaryChartPoints,
    benefitsBreakdown: computeBenefitsBreakdown(
      // At storage precision, so the preview prints the amounts the stored
      // rows (admin screen, PDF) will.
      parsed.employees.map((employee) => ({
        gender: employee.gender,
        ...parsedPayComponents(employee),
      })),
    ),
    // 6. Ábendingar — derived from the decomposition above, never stored. A
    //    SECOND instrument over the same data, asking whose pay is far from what
    //    their stig imply rather than who carries the gender gap, and carrying no
    //    obligation at all. Computed here so the preview and the frozen result
    //    agree; `ReportResultModel.fromModel` derives it the same way on read.
    payDispersion: computePayDispersion(
      wageGapDecomposition,
      core.payDispersionBasis,
    ),
    // The "Karlar og konur" view, and what the PDF prints. Only when there
    // are kynsegin to leave out — otherwise it would equal `payDispersion`.
    payDispersionWithoutNeutral: core.neutralComparison
      ? computePayDispersionWithoutNeutral(wageGapDecomposition)
      : null,
  }
}
