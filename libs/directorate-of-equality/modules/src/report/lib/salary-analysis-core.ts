import {
  computeNeutralComparison,
  type NeutralComparisonSnapshot,
  roundNeutralComparisonSnapshot,
} from './neutral-comparison'
import {
  computePayDispersionBasis,
  type PayDispersionBasisSnapshot,
  roundPayDispersionBasisSnapshot,
} from './pay-dispersion-basis'
import {
  computeWageGapDecomposition,
  roundWageGapDecompositionSnapshot,
  type WageGapDecompositionSnapshot,
  type WageGapEmployeeInput,
} from './wage-gap-decomposition'

/**
 * Everything the salary analysis computes over one set of rows (calculation
 * `v5`), rounded with the persistence precisions:
 *
 * - `decomposition` — the BINDING men vs women gap, its lágmarksmengi and the
 *   3,9% verdict. Kynsegin are not in it.
 * - `neutralComparison` — men vs kynsegin, for information only. `null` when
 *   there are no kynsegin.
 * - `payDispersionBasis` — the gender-blind fit over everyone that ábendingar
 *   are measured against, and the source of the chart points.
 *
 * ⚠️ **The one entry point for every channel.** The island.is preview, the
 * draft analysis and the frozen `report_result` all call this, so a figure an
 * applicant previews is the figure that is frozen at submit. Do not call the
 * three parts separately in a new caller — that is how two of them drift.
 */
export type SalaryAnalysisCore = {
  decomposition: WageGapDecompositionSnapshot
  neutralComparison: NeutralComparisonSnapshot | null
  payDispersionBasis: PayDispersionBasisSnapshot
}

export function computeSalaryAnalysisCore(input: {
  employees: WageGapEmployeeInput[]
  benchmarkPercent: number
}): SalaryAnalysisCore {
  const decomposition = roundWageGapDecompositionSnapshot(
    computeWageGapDecomposition(input),
  )

  return {
    decomposition,
    neutralComparison: roundNeutralComparisonSnapshot(
      computeNeutralComparison({ employees: input.employees }),
    ),
    payDispersionBasis: roundPayDispersionBasisSnapshot(
      computePayDispersionBasis({
        employees: input.employees,
        decomposition,
      }),
    ),
  }
}

export type SalaryChartPoint = {
  ordinal: number
  gender: WageGapEmployeeInput['gender']
  score: number
  hourlyWage: number
}

/**
 * Every usable employee, with raw gender — the single source both charts draw
 * from on a `v5` report. Derived from the basis rather than stored separately,
 * so the points and the ábendingar marked on them come from the same rows.
 * Rows with a non-positive tímakaup are not in the basis, so the chart never
 * plots a zero or negative wage.
 */
export function toSalaryChartPoints(
  basis: PayDispersionBasisSnapshot,
): SalaryChartPoint[] {
  return basis.employees.map((e) => ({
    ordinal: e.ordinal,
    gender: e.gender,
    score: e.score,
    hourlyWage: e.hourlyWage,
  }))
}
