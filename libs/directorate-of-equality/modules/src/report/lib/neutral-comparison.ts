import { GenderEnum } from '../models/report.enums'
import type { LinearFit } from './linear-fit'
import {
  attributeGap,
  gapPercentFromLog,
  gapPercentFromMeans,
  WageGapDirectionEnum,
  type WageGapEmployeeInput,
  WageGapWarningEnum,
} from './wage-gap-decomposition'

/**
 * Men vs kynsegin — **for information only** (calculation `v5`).
 *
 * Every gap is measured against men, but only men vs women is binding: that is
 * the
 * comparison the regulation defines, and kynsegin are usually one or two people
 * in a company, so a binding comparison would judge individuals' pay and point
 * an úrbótaáætlun at them. So this figure is computed with exactly the same
 * method as the binding one — a pooled (Neumark) fit on `log(tímakaup)` over
 * the two cohorts compared, here men and kynsegin — and then decides nothing:
 *
 * - no benchmark verdict, no 3,9% test;
 * - no lágmarksmengi, no list of employees. With one kynsegin employee such a
 *   list would simply name them.
 *
 * The fit is PAIRWISE (men + kynsegin), never shared with the binding one, so
 * adding a kynsegin employee cannot move the men vs women figure.
 *
 * `null` when the data has no kynsegin row at all — the single switch every
 * surface gates its kynsegin elements on. Non-null whenever any kynsegin row
 * exists, even when the comparison is blocked, so the surfaces can still say
 * why.
 */
export enum NeutralGapDirectionEnum {
  /** í óhag kynsegin — men are paid more. */
  NEUTRAL = 'NEUTRAL',
  /** í óhag karla — kynsegin are paid more. */
  MALE = 'MALE',
  NONE = 'NONE',
}

export enum NeutralComparisonBlockerEnum {
  /** No men with a usable wage. */
  EMPTY_MALE_COHORT = 'EMPTY_MALE_COHORT',
  /** Kynsegin rows exist, but none with a usable wage. */
  EMPTY_NEUTRAL_COHORT = 'EMPTY_NEUTRAL_COHORT',
}

export type NeutralComparisonSnapshot = {
  available: boolean
  blockers: NeutralComparisonBlockerEnum[]
  /**
   * The subset of {@link WageGapWarningEnum} that applies to a pairwise fit:
   * `ROWS_EXCLUDED_NON_POSITIVE_WAGE` (kynsegin rows only — the men's
   * exclusions are already reported on the binding snapshot),
   * `NO_SCORE_VARIATION` and `NO_SCORE_OVERLAP`.
   */
  warnings: WageGapWarningEnum[]
  /**
   * `male` and `neutral` are usable rows. `excluded` is kynsegin rows dropped
   * for a non-positive wage. The full kynsegin headcount is
   * `wageGapDecomposition.counts.neutral`.
   */
  counts: { male: number; neutral: number; excluded: number }
  /** The pairwise men + kynsegin pooled fit. Stored for reproducibility. */
  pooledFit: LinearFit | null
  rawGapLog: number | null
  explainedLog: number | null
  oskyrtLog: number | null
  /** Arithmetic means, as on the binding snapshot. */
  meanHourlyWageMale: number | null
  meanHourlyWageNeutral: number | null
  /** Óleiðréttur: arithmetic means, higher-paid denominator. */
  rawGapPercent: number | null
  rawGapDirection: NeutralGapDirectionEnum | null
  /** Leiðréttur: the óskýrt term, `1 − exp(−|Δ|)`. */
  oskyrtPercent: number | null
  oskyrtDirection: NeutralGapDirectionEnum | null
}

/**
 * The binding module speaks of a "female" side; here the non-male side is
 * kynsegin. Translated once, so the direction can never be read as women.
 */
const toNeutralDirection = (
  direction: WageGapDirectionEnum | null,
): NeutralGapDirectionEnum | null =>
  direction === WageGapDirectionEnum.FEMALE
    ? NeutralGapDirectionEnum.NEUTRAL
    : direction === WageGapDirectionEnum.MALE
      ? NeutralGapDirectionEnum.MALE
      : direction === WageGapDirectionEnum.NONE
        ? NeutralGapDirectionEnum.NONE
        : null

const isUsable = (e: WageGapEmployeeInput) =>
  Number.isFinite(e.hourlyWage) && e.hourlyWage > 0

const mean = (values: number[]): number | null =>
  values.length === 0
    ? null
    : values.reduce((total, v) => total + v, 0) / values.length

export function computeNeutralComparison(input: {
  employees: WageGapEmployeeInput[]
}): NeutralComparisonSnapshot | null {
  const neutralRows = input.employees.filter(
    (e) => e.gender === GenderEnum.NEUTRAL,
  )
  if (neutralRows.length === 0) return null

  const men = input.employees.filter(
    (e) => e.gender === GenderEnum.MALE && isUsable(e),
  )
  const neutral = neutralRows.filter(isUsable)
  const excluded = neutralRows.length - neutral.length

  const warnings: WageGapWarningEnum[] = []
  if (excluded > 0) {
    warnings.push(WageGapWarningEnum.ROWS_EXCLUDED_NON_POSITIVE_WAGE)
  }

  const meanHourlyWageMale = mean(men.map((e) => e.hourlyWage))
  const meanHourlyWageNeutral = mean(neutral.map((e) => e.hourlyWage))
  const counts = { male: men.length, neutral: neutral.length, excluded }

  const blockers: NeutralComparisonBlockerEnum[] = []
  if (men.length === 0) {
    blockers.push(NeutralComparisonBlockerEnum.EMPTY_MALE_COHORT)
  }
  if (neutral.length === 0) {
    blockers.push(NeutralComparisonBlockerEnum.EMPTY_NEUTRAL_COHORT)
  }
  if (blockers.length > 0) {
    return {
      available: false,
      blockers,
      warnings,
      counts,
      pooledFit: null,
      rawGapLog: null,
      explainedLog: null,
      oskyrtLog: null,
      meanHourlyWageMale,
      meanHourlyWageNeutral,
      rawGapPercent: null,
      rawGapDirection: null,
      oskyrtPercent: null,
      oskyrtDirection: null,
    }
  }

  // Input order preserved (men and kynsegin interleaved as they arrived), so
  // the fit is a pure function of the data, as on the binding side.
  const usable = input.employees.filter(
    (e) =>
      (e.gender === GenderEnum.MALE || e.gender === GenderEnum.NEUTRAL) &&
      isUsable(e),
  )
  const core = attributeGap(usable, (e) => e.gender === GenderEnum.MALE)

  if (core.pooledFit.xSumSquares <= 0) {
    warnings.push(WageGapWarningEnum.NO_SCORE_VARIATION)
  }
  const range = (rows: WageGapEmployeeInput[]) => ({
    from: Math.min(...rows.map((e) => e.score)),
    to: Math.max(...rows.map((e) => e.score)),
  })
  const maleRange = range(men)
  const neutralRange = range(neutral)
  if (maleRange.from > neutralRange.to || neutralRange.from > maleRange.to) {
    warnings.push(WageGapWarningEnum.NO_SCORE_OVERLAP)
  }

  const raw = gapPercentFromMeans(meanHourlyWageMale, meanHourlyWageNeutral)
  const oskyrt = gapPercentFromLog(core.oskyrtLog)

  return {
    available: true,
    blockers: [],
    warnings,
    counts,
    pooledFit: core.pooledFit,
    rawGapLog: core.rawGapLog,
    explainedLog: core.explained,
    oskyrtLog: core.oskyrtLog,
    meanHourlyWageMale,
    meanHourlyWageNeutral,
    rawGapPercent: raw.percent,
    rawGapDirection: toNeutralDirection(raw.direction),
    oskyrtPercent: oskyrt.percent,
    oskyrtDirection: toNeutralDirection(oskyrt.direction),
  }
}

const roundTo = (value: number | null, precision: number): number | null =>
  value === null || !Number.isFinite(value)
    ? null
    : Number(value.toFixed(precision))

/** Same precisions as `roundWageGapDecompositionSnapshot`. */
export function roundNeutralComparisonSnapshot(
  snapshot: NeutralComparisonSnapshot | null,
  logPrecision = 6,
  percentPrecision = 4,
): NeutralComparisonSnapshot | null {
  if (snapshot === null) return null
  return {
    ...snapshot,
    pooledFit: snapshot.pooledFit && {
      ...snapshot.pooledFit,
      slope: roundTo(snapshot.pooledFit.slope, logPrecision),
      intercept: roundTo(snapshot.pooledFit.intercept, logPrecision),
      xMean: roundTo(snapshot.pooledFit.xMean, percentPrecision),
      yMean: roundTo(snapshot.pooledFit.yMean, logPrecision),
      rSquared: roundTo(snapshot.pooledFit.rSquared, percentPrecision),
    },
    rawGapLog: roundTo(snapshot.rawGapLog, logPrecision),
    explainedLog: roundTo(snapshot.explainedLog, logPrecision),
    oskyrtLog: roundTo(snapshot.oskyrtLog, logPrecision),
    meanHourlyWageMale: roundTo(snapshot.meanHourlyWageMale, 2),
    meanHourlyWageNeutral: roundTo(snapshot.meanHourlyWageNeutral, 2),
    rawGapPercent: roundTo(snapshot.rawGapPercent, percentPrecision),
    oskyrtPercent: roundTo(snapshot.oskyrtPercent, percentPrecision),
  }
}
