import { computeBenefitsBreakdown } from '../../report-statistics/lib/benefits-breakdown'
import { computePayDispersion } from '../../report-statistics/lib/pay-dispersion'
import { computePayDispersionWithoutNeutral } from '../../report-statistics/lib/pay-dispersion-without-neutral'
import { GenderEnum } from '../models/report.model'
import {
  computeNeutralComparison,
  NeutralComparisonBlockerEnum,
  NeutralGapDirectionEnum,
} from './neutral-comparison'
import {
  computeSalaryAnalysisCore,
  toSalaryChartPoints,
} from './salary-analysis-core'
import {
  computeWageGapDecomposition,
  gapPercentFromMeans,
  roundWageGapDecompositionSnapshot,
  type WageGapEmployeeInput,
  WageGapWarningEnum,
} from './wage-gap-decomposition'

const BENCHMARK = 3.9

const employee = (
  ordinal: number,
  gender: GenderEnum,
  score: number,
  hourlyWage: number,
): WageGapEmployeeInput => ({ ordinal, gender, score, hourlyWage })

/**
 * Fourteen men and women — above the ábendingar floor of 12 — with one woman
 * well below the line, so ábendingar have something to list.
 */
const menAndWomen = (): WageGapEmployeeInput[] => [
  employee(1, GenderEnum.MALE, 200, 3100),
  employee(2, GenderEnum.MALE, 300, 3800),
  employee(3, GenderEnum.MALE, 400, 4300),
  employee(4, GenderEnum.MALE, 500, 5200),
  employee(5, GenderEnum.MALE, 600, 6100),
  employee(6, GenderEnum.MALE, 350, 4000),
  employee(7, GenderEnum.MALE, 450, 4700),
  employee(8, GenderEnum.FEMALE, 200, 2900),
  employee(9, GenderEnum.FEMALE, 300, 3500),
  employee(10, GenderEnum.FEMALE, 400, 4150),
  employee(11, GenderEnum.FEMALE, 500, 3200),
  employee(12, GenderEnum.FEMALE, 600, 5900),
  employee(13, GenderEnum.FEMALE, 350, 3900),
  employee(14, GenderEnum.FEMALE, 450, 4600),
]

const withKynsegin = (): WageGapEmployeeInput[] => [
  ...menAndWomen(),
  employee(15, GenderEnum.NEUTRAL, 300, 3400),
  employee(16, GenderEnum.NEUTRAL, 500, 4600),
]

const core = (employees: WageGapEmployeeInput[]) =>
  computeSalaryAnalysisCore({ employees, benchmarkPercent: BENCHMARK })

describe('salary-analysis-core (calculation v5)', () => {
  describe('no kynsegin — nothing changes', () => {
    /**
     * The regression guard for the whole change. A report without kynsegin
     * must read exactly as it did before v5: the same decomposition, and
     * ábendingar measured against a basis that IS the binding fit.
     */
    it('measures ábendingar against a basis identical to the binding fit', () => {
      const { decomposition, payDispersionBasis } = core(menAndWomen())

      expect(payDispersionBasis.pooledFit).toEqual(decomposition.pooledFit)
      expect(payDispersionBasis.employees).toEqual(
        decomposition.employees.map((e) => ({
          ordinal: e.ordinal,
          gender: e.gender,
          score: e.score,
          hourlyWage: e.hourlyWage,
          expectedHourlyWage: e.expectedHourlyWage,
          deviationPercent: e.deviationPercent,
          residualLog: e.residualLog,
          payStatus: e.payStatus,
          inMinimumSet: e.inMinimumSet,
        })),
      )
      expect(
        JSON.stringify(computePayDispersion(decomposition, payDispersionBasis)),
      ).toBe(JSON.stringify(computePayDispersion(decomposition)))
    })

    it('returns no neutral comparison', () => {
      expect(core(menAndWomen()).neutralComparison).toBeNull()
    })

    it('rounds the decomposition exactly as the persistence path does', () => {
      expect(core(menAndWomen()).decomposition).toEqual(
        roundWageGapDecompositionSnapshot(
          computeWageGapDecomposition({
            employees: menAndWomen(),
            benchmarkPercent: BENCHMARK,
          }),
        ),
      )
    })
  })

  describe('with kynsegin', () => {
    it('leaves the binding men vs women figure untouched', () => {
      const without = core(menAndWomen()).decomposition
      const withN = core(withKynsegin()).decomposition

      expect(withN.oskyrtLog).toBe(without.oskyrtLog)
      expect(withN.oskyrtWithinBenchmark).toBe(without.oskyrtWithinBenchmark)
      expect(withN.employees).toEqual(without.employees)
      expect(withN.counts.neutral).toBe(2)
      expect(withN.warnings).toContain(
        WageGapWarningEnum.NEUTRAL_EXCLUDED_FROM_GAP,
      )
    })

    it('never puts a kynsegin employee in the lágmarksmengi', () => {
      const { decomposition } = core(withKynsegin())
      expect(
        decomposition.employees.some((e) => e.gender === GenderEnum.NEUTRAL),
      ).toBe(false)
    })

    it('plots every usable employee, kynsegin included', () => {
      const points = toSalaryChartPoints(
        core(withKynsegin()).payDispersionBasis,
      )
      expect(points).toHaveLength(16)
      expect(points.filter((p) => p.gender === GenderEnum.NEUTRAL)).toEqual([
        {
          ordinal: 15,
          gender: GenderEnum.NEUTRAL,
          score: 300,
          hourlyWage: 3400,
        },
        {
          ordinal: 16,
          gender: GenderEnum.NEUTRAL,
          score: 500,
          hourlyWage: 4600,
        },
      ])
    })

    it('measures kynsegin in ábendingar against the gender-blind fit', () => {
      const employees = [
        ...menAndWomen(),
        // Far below anyone at this score.
        employee(15, GenderEnum.NEUTRAL, 600, 2500),
      ]
      const { decomposition, payDispersionBasis } = core(employees)
      const dispersion = computePayDispersion(decomposition, payDispersionBasis)

      expect(dispersion.available).toBe(true)
      expect(dispersion.employees.map((e) => e.employeeOrdinal)).toContain(15)
      expect(payDispersionBasis.pooledFit?.sampleCount).toBe(15)
    })
  })

  describe('one gender, no kynsegin — unchanged from before v5', () => {
    // Twelve men with varied scores: the gender-blind basis could be fitted,
    // but without kynsegin a report must read as it did before v5, where a
    // single-gender workforce has no ábendingar (GAP_NOT_COMPUTABLE).
    const employees = Array.from({ length: 12 }, (_, i) =>
      employee(
        i + 1,
        GenderEnum.MALE,
        200 + i * 40,
        3000 + i * 250 + (i % 3) * 90,
      ),
    )

    it('keeps ábendingar blocked, exactly as without a basis', () => {
      const { decomposition, payDispersionBasis } = core(employees)
      const withBasis = computePayDispersion(decomposition, payDispersionBasis)

      expect(withBasis.available).toBe(false)
      expect(JSON.stringify(withBasis)).toBe(
        JSON.stringify(computePayDispersion(decomposition)),
      )
    })
  })

  describe('men and kynsegin, no women', () => {
    const employees = [
      ...menAndWomen().filter((e) => e.gender === GenderEnum.MALE),
      employee(20, GenderEnum.NEUTRAL, 300, 3300),
      employee(21, GenderEnum.NEUTRAL, 400, 4200),
      employee(22, GenderEnum.NEUTRAL, 500, 4900),
      employee(23, GenderEnum.NEUTRAL, 600, 6000),
      employee(24, GenderEnum.NEUTRAL, 250, 3000),
    ]

    it('has no binding gap', () => {
      const { decomposition } = core(employees)
      expect(decomposition.oskyrtAvailable).toBe(false)
      expect(decomposition.oskyrtWithinBenchmark).toBeNull()
      expect(decomposition.employees).toEqual([])
    })

    it('still produces ábendingar, over everyone', () => {
      const { decomposition, payDispersionBasis } = core(employees)
      const dispersion = computePayDispersion(decomposition, payDispersionBasis)

      expect(dispersion.blockers).toEqual([])
      expect(dispersion.available).toBe(true)
      expect(dispersion.population).toBe('ALL_EMPLOYEES')
    })

    it('still has chart points for the men', () => {
      const points = toSalaryChartPoints(core(employees).payDispersionBasis)
      expect(points.filter((p) => p.gender === GenderEnum.MALE)).toHaveLength(7)
    })
  })
})

describe('neutral-comparison', () => {
  it('is null when there are no kynsegin', () => {
    expect(computeNeutralComparison({ employees: menAndWomen() })).toBeNull()
  })

  it('compares men with kynsegin using arithmetic means for óleiðréttur', () => {
    const employees = withKynsegin()
    const comparison = computeNeutralComparison({ employees })
    const men = employees.filter((e) => e.gender === GenderEnum.MALE)
    const kynsegin = employees.filter((e) => e.gender === GenderEnum.NEUTRAL)
    const mean = (rows: WageGapEmployeeInput[]) =>
      rows.reduce((t, e) => t + e.hourlyWage, 0) / rows.length

    expect(comparison?.available).toBe(true)
    expect(comparison?.counts).toEqual({ male: 7, neutral: 2, excluded: 0 })
    expect(comparison?.meanHourlyWageMale).toBe(mean(men))
    expect(comparison?.meanHourlyWageNeutral).toBe(mean(kynsegin))
    expect(comparison?.rawGapPercent).toBe(
      gapPercentFromMeans(mean(men), mean(kynsegin)).percent,
    )
    expect(comparison?.rawGapDirection).toBe(NeutralGapDirectionEnum.NEUTRAL)
  })

  it('matches a pairwise men + kynsegin run of the binding method', () => {
    const employees = withKynsegin()
    const comparison = computeNeutralComparison({ employees })
    // The same method, relabelled: kynsegin in the place of women.
    const relabelled = computeWageGapDecomposition({
      employees: employees
        .filter((e) => e.gender !== GenderEnum.FEMALE)
        .map((e) =>
          e.gender === GenderEnum.NEUTRAL
            ? { ...e, gender: GenderEnum.FEMALE }
            : e,
        ),
      benchmarkPercent: BENCHMARK,
    })

    expect(comparison?.oskyrtLog).toBeCloseTo(relabelled.oskyrtLog ?? 0, 12)
    expect(comparison?.oskyrtPercent).toBeCloseTo(
      relabelled.oskyrtPercent ?? 0,
      12,
    )
    expect(comparison?.pooledFit).toEqual(relabelled.pooledFit)
  })

  it('stays non-null when blocked, so surfaces can say why', () => {
    const comparison = computeNeutralComparison({
      employees: [
        employee(1, GenderEnum.FEMALE, 300, 4000),
        employee(2, GenderEnum.NEUTRAL, 300, 3800),
      ],
    })

    expect(comparison).not.toBeNull()
    expect(comparison?.available).toBe(false)
    expect(comparison?.blockers).toEqual([
      NeutralComparisonBlockerEnum.EMPTY_MALE_COHORT,
    ])
    expect(comparison?.meanHourlyWageNeutral).toBe(3800)
    expect(comparison?.oskyrtPercent).toBeNull()
  })

  it('counts kynsegin with no usable wage as excluded, and blocks', () => {
    const comparison = computeNeutralComparison({
      employees: [
        employee(1, GenderEnum.MALE, 300, 4000),
        employee(2, GenderEnum.NEUTRAL, 300, 0),
      ],
    })

    expect(comparison?.counts).toEqual({ male: 1, neutral: 0, excluded: 1 })
    expect(comparison?.blockers).toEqual([
      NeutralComparisonBlockerEnum.EMPTY_NEUTRAL_COHORT,
    ])
    expect(comparison?.warnings).toContain(
      WageGapWarningEnum.ROWS_EXCLUDED_NON_POSITIVE_WAGE,
    )
    expect(comparison?.meanHourlyWageNeutral).toBeNull()
  })

  it('reports í óhag karla when kynsegin are paid more', () => {
    const comparison = computeNeutralComparison({
      employees: [
        employee(1, GenderEnum.MALE, 300, 3000),
        employee(2, GenderEnum.MALE, 500, 4000),
        employee(3, GenderEnum.NEUTRAL, 300, 3600),
        employee(4, GenderEnum.NEUTRAL, 500, 4800),
      ],
    })

    expect(comparison?.rawGapDirection).toBe(NeutralGapDirectionEnum.MALE)
    expect(comparison?.oskyrtDirection).toBe(NeutralGapDirectionEnum.MALE)
  })
})

/**
 * The "Karlar og konur" view: every figure as if kynsegin did not exist, and
 * exactly what the salary PDF prints.
 */
describe('without kynsegin ("Karlar og konur")', () => {
  it('lists the same ábendingar as a report that never had kynsegin', () => {
    const employees = [
      ...menAndWomen(),
      employee(15, GenderEnum.NEUTRAL, 600, 2500),
    ]
    const without = computePayDispersionWithoutNeutral(
      core(employees).decomposition,
    )
    const neverHad = core(menAndWomen())

    expect(without.employees.map((e) => e.employeeOrdinal)).not.toContain(15)
    expect(JSON.stringify(without)).toBe(
      JSON.stringify(
        computePayDispersion(
          neverHad.decomposition,
          neverHad.payDispersionBasis,
        ),
      ),
    )
  })

  it('has no ábendingar for men + kynsegin with no women, as for men only', () => {
    const employees = [
      ...menAndWomen().filter((e) => e.gender === GenderEnum.MALE),
      employee(20, GenderEnum.NEUTRAL, 300, 2000),
      employee(21, GenderEnum.NEUTRAL, 400, 4200),
    ]
    const without = computePayDispersionWithoutNeutral(
      core(employees).decomposition,
    )

    expect(without.available).toBe(false)
    expect(without.employees).toEqual([])
  })

  it('gives a Samtals row over men and women only', () => {
    const breakdown = computeBenefitsBreakdown([
      { gender: GenderEnum.MALE, bonus: 100, additional: 0 },
      { gender: GenderEnum.FEMALE, bonus: 300, additional: 0 },
      { gender: GenderEnum.NEUTRAL, bonus: 1100, additional: 0 },
    ])

    expect(breakdown.overall.averageBonusSalary).toBe(500)
    expect(breakdown.overall.count).toBe(3)
    expect(breakdown.overallWithoutNeutral?.averageBonusSalary).toBe(200)
    expect(breakdown.overallWithoutNeutral?.count).toBe(2)
  })

  it('has no separate Samtals row when there are no kynsegin', () => {
    const breakdown = computeBenefitsBreakdown([
      { gender: GenderEnum.MALE, bonus: 100, additional: 0 },
      { gender: GenderEnum.FEMALE, bonus: 300, additional: 0 },
    ])
    expect(breakdown.overallWithoutNeutral).toBeNull()
  })
})
