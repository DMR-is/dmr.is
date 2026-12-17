import {
  computeWageGapPercent,
  roundNullable,
} from '../../report/lib/compensation-aggregates'
import { GenderEnum } from '../../report/models/report.enums'
import type {
  BenefitsBreakdownDto,
  GenderBenefitsDto,
} from '../dto/benefits-breakdown.dto'

export type BenefitsRow = {
  gender: GenderEnum
  /** Aukagreiðslur — incidental pay, kr. */
  bonus: number
  /** Viðbótarlaun — fixed additional pay, kr. */
  additional: number
}

/**
 * Aukagreiðslur og viðbótarlaun by gender, as AMOUNTS.
 *
 * ⚠️ **Every row, including rows with a non-positive tímakaup.** The tímakaup
 * exclusion is about rates; these are amounts, and someone paid only in
 * aukagreiðslur — no regluleg laun, so no usable tímakaup — is exactly who this
 * figure must include. Its counts can therefore be higher than the
 * decomposition's. That is intended.
 *
 * ⚠️ **Three groups (calculation `v5`).** `female` is women only; `neutral` is
 * kynsegin, and `null` when there are none — the same rule as
 * `neutralComparison`, so a surface gates every kynsegin element on one switch.
 * The three gaps stay men vs women. `overallWithoutNeutral` is the Samtals
 * row for the "Karlar og konur" view (and the salary PDF): men and women only.
 *
 * ⚠️ An hourly version was written and reverted 2026-08-20: a fixed car
 * allowance is not earned per hour. See `ReportStatisticsService`.
 */
export function computeBenefitsBreakdown(
  rows: BenefitsRow[],
): BenefitsBreakdownDto {
  const males = rows.filter((r) => r.gender === GenderEnum.MALE)
  const females = rows.filter((r) => r.gender === GenderEnum.FEMALE)
  const neutrals = rows.filter((r) => r.gender === GenderEnum.NEUTRAL)

  const maleData = build(males)
  const femaleData = build(females)

  return {
    male: maleData,
    female: femaleData,
    neutral: neutrals.length > 0 ? build(neutrals) : null,
    overall: build(rows),
    overallWithoutNeutral:
      neutrals.length > 0 ? build([...males, ...females]) : null,
    bonusWageGapPercent: computeWageGap(
      males.length > 0 ? maleData.averageBonusSalary : null,
      females.length > 0 ? femaleData.averageBonusSalary : null,
    ),
    additionalWageGapPercent: computeWageGap(
      males.length > 0 ? maleData.averageAdditionalSalary : null,
      females.length > 0 ? femaleData.averageAdditionalSalary : null,
    ),
    totalWageGapPercent: computeWageGap(
      males.length > 0 ? maleData.averageTotal : null,
      females.length > 0 ? femaleData.averageTotal : null,
    ),
  }
}

function build(group: BenefitsRow[]): GenderBenefitsDto {
  const bonuses = group.map((r) => r.bonus)
  const additionals = group.map((r) => r.additional)
  const totals = group.map((r) => r.bonus + r.additional)

  return {
    averageBonusSalary: Math.round(avg(bonuses)),
    averageAdditionalSalary: Math.round(avg(additionals)),
    averageTotal: Math.round(avg(totals)),
    medianBonusSalary: Math.round(med(bonuses)),
    medianAdditionalSalary: Math.round(med(additionals)),
    medianTotal: Math.round(med(totals)),
    count: group.length,
  }
}

function avg(values: number[]): number {
  return values.reduce((sum, v) => sum + v, 0) / values.length
}

function med(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 0
    ? (sorted[mid - 1] + sorted[mid]) / 2
    : sorted[mid]
}

function computeWageGap(
  maleAvg: number | null,
  femaleAvg: number | null,
): number | null {
  return roundNullable(computeWageGapPercent(maleAvg, femaleAvg), 1)
}
