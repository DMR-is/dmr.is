import { fitLinear, type LinearFit } from './linear-fit'
import {
  PayStatusEnum,
  type WageGapDecompositionSnapshot,
  type WageGapEmployeeInput,
  type WageGapEmployeeSnapshot,
} from './wage-gap-decomposition'

/**
 * One employee measured against the gender-blind line. The fields ábendingar
 * read and publish — a strict subset of {@link WageGapEmployeeSnapshot}, so a
 * `v4` decomposition snapshot still satisfies it unchanged.
 */
export type PayDispersionBasisEmployee = Pick<
  WageGapEmployeeSnapshot,
  | 'ordinal'
  | 'gender'
  | 'score'
  | 'hourlyWage'
  | 'expectedHourlyWage'
  | 'deviationPercent'
  | 'residualLog'
  | 'payStatus'
  | 'inMinimumSet'
>

/**
 * What ábendingar are measured against (calculation `v5`): ONE fit of
 * `log(tímakaup)` on starfsmatsstig over **every** usable employee, whatever
 * their gender.
 *
 * Until `v5` ábendingar read the binding decomposition's pooled fit and
 * residuals. That fit is now men + women only, and ábendingar ask a question
 * with no gender in it — *whose pay is far from what their stig imply* — so
 * they get their own line, over everyone:
 *
 * - kynsegin employees appear in ábendingar like anyone else;
 * - a workforce of men and kynsegin with no women — where the binding gap
 *   cannot be computed — still gets ábendingar.
 *
 * ⚠️ **With no kynsegin in the data this is the binding fit, bit for bit.**
 * Same rows, same order, same arithmetic as `attributeGap`, so every ábending
 * is unchanged for a report without kynsegin. A spec pins that.
 *
 * Also the source of `chartPoints`: every usable employee, with raw gender.
 */
export type PayDispersionBasisSnapshot = {
  pooledFit: LinearFit | null
  employees: PayDispersionBasisEmployee[]
}

export function computePayDispersionBasis(input: {
  employees: WageGapEmployeeInput[]
  /** Supplies `inMinimumSet`, so ábendingar can withhold the lágmarksmengi. */
  decomposition: Pick<WageGapDecompositionSnapshot, 'employees'>
}): PayDispersionBasisSnapshot {
  const usable = input.employees.filter(
    (e) => Number.isFinite(e.hourlyWage) && e.hourlyWage > 0,
  )
  if (usable.length === 0) return { pooledFit: null, employees: [] }

  const inMinimumSet = new Set(
    input.decomposition.employees
      .filter((e) => e.inMinimumSet)
      .map((e) => e.ordinal),
  )

  // ⚠️ Written exactly as `attributeGap` writes it — same expression order —
  // so the no-kynsegin case reproduces the binding fit to the last bit.
  const logWage = (e: WageGapEmployeeInput) => Math.log(e.hourlyWage)
  const pooledFit = fitLinear(
    usable.map((e) => ({ x: e.score, y: logWage(e) })),
  )

  const employees = usable.map((e): PayDispersionBasisEmployee => {
    const fitted = (pooledFit.intercept ?? 0) + (pooledFit.slope ?? 0) * e.score
    const residualLog = logWage(e) - fitted
    return {
      ordinal: e.ordinal,
      gender: e.gender,
      score: e.score,
      hourlyWage: e.hourlyWage,
      expectedHourlyWage: Math.exp(fitted),
      deviationPercent: (Math.exp(residualLog) - 1) * 100,
      residualLog,
      payStatus:
        residualLog < 0
          ? PayStatusEnum.UNDERPAID
          : residualLog > 0
            ? PayStatusEnum.OVERPAID
            : PayStatusEnum.ON_LINE,
      inMinimumSet: inMinimumSet.has(e.ordinal),
    }
  })

  return { pooledFit, employees }
}

const roundTo = (value: number | null, precision: number): number | null =>
  value === null || !Number.isFinite(value)
    ? null
    : Number(value.toFixed(precision))

/** Same precisions as `roundWageGapDecompositionSnapshot`, field for field. */
export function roundPayDispersionBasisSnapshot(
  snapshot: PayDispersionBasisSnapshot,
  logPrecision = 6,
  percentPrecision = 4,
): PayDispersionBasisSnapshot {
  return {
    pooledFit: snapshot.pooledFit && {
      ...snapshot.pooledFit,
      slope: roundTo(snapshot.pooledFit.slope, logPrecision),
      intercept: roundTo(snapshot.pooledFit.intercept, logPrecision),
      xMean: roundTo(snapshot.pooledFit.xMean, percentPrecision),
      yMean: roundTo(snapshot.pooledFit.yMean, logPrecision),
      xSumSquares: snapshot.pooledFit.xSumSquares,
      rSquared: roundTo(snapshot.pooledFit.rSquared, percentPrecision),
    },
    employees: snapshot.employees.map((e) => ({
      ...e,
      hourlyWage: roundTo(e.hourlyWage, 2) ?? 0,
      expectedHourlyWage: roundTo(e.expectedHourlyWage, 2) ?? 0,
      deviationPercent: roundTo(e.deviationPercent, percentPrecision) ?? 0,
      residualLog: roundTo(e.residualLog, logPrecision) ?? 0,
    })),
  }
}
