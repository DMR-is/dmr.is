import {
  computeSalaryAnalysisCore,
  toSalaryChartPoints,
} from '../../report/lib/salary-analysis-core'
import { type WageGapEmployeeInput } from '../../report/lib/wage-gap-decomposition'
import { GenderEnum } from '../../report/models/report.enums'
import { computePayDispersion } from '../../report-statistics/lib/pay-dispersion'
import { computePayDispersionWithoutNeutral } from '../../report-statistics/lib/pay-dispersion-without-neutral'
import { ReportResultModel } from './report-result.model'

const employee = (
  ordinal: number,
  gender: GenderEnum,
  score: number,
  hourlyWage: number,
): WageGapEmployeeInput => ({ ordinal, gender, score, hourlyWage })

/** Fourteen men and women, above the ábendingar floor of 12. */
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

/** A frozen row as `ReportResultService.create` would write it. */
const frozen = (
  calculationVersion: string,
  employees: WageGapEmployeeInput[],
): ReportResultModel => {
  const core = computeSalaryAnalysisCore({ employees, benchmarkPercent: 3.9 })
  const isV5 = calculationVersion === 'v5'
  return {
    id: 'result-1',
    reportId: 'report-1',
    salaryDifferenceThresholdPercent: 3.9,
    calculationVersion,
    salarySnapshot: {},
    wageGapDecompositionSnapshot: core.decomposition,
    neutralComparisonSnapshot: isV5 ? core.neutralComparison : null,
    payDispersionBasisSnapshot: isV5 ? core.payDispersionBasis : null,
  } as unknown as ReportResultModel
}

describe('ReportResultModel.fromModel', () => {
  // No backfill: a pre-v5 row has neither snapshot, and every v5 field reads
  // null so clients keep the old paths.
  it('reads a v4 row with every v5 field null', () => {
    const model = frozen('v4', withKynsegin())

    const dto = ReportResultModel.fromModel(model)

    expect(dto.calculationVersion).toBe('v4')
    expect(dto.neutralComparison).toBeNull()
    expect(dto.chartPoints).toBeNull()
    expect(dto.payDispersionWithoutNeutral).toBeNull()
    expect(dto.payDispersion).toEqual(
      computePayDispersion(model.wageGapDecompositionSnapshot, null),
    )
  })

  it('reads a v5 row without kynsegin with no kynsegin fields', () => {
    const model = frozen('v5', menAndWomen())

    const dto = ReportResultModel.fromModel(model)

    expect(dto.neutralComparison).toBeNull()
    expect(dto.payDispersionWithoutNeutral).toBeNull()
    expect(model.payDispersionBasisSnapshot).not.toBeNull()
    expect(dto.chartPoints).toEqual(
      toSalaryChartPoints(
        model.payDispersionBasisSnapshot as NonNullable<
          typeof model.payDispersionBasisSnapshot
        >,
      ),
    )
    // Without kynsegin the basis is not used: the same ábendingar as before v5.
    expect(dto.payDispersion).toEqual(
      computePayDispersion(model.wageGapDecompositionSnapshot, null),
    )
  })

  it('reads a v5 row with kynsegin with both views', () => {
    const model = frozen('v5', withKynsegin())

    const dto = ReportResultModel.fromModel(model)

    expect(dto.neutralComparison).toEqual(model.neutralComparisonSnapshot)
    expect(dto.chartPoints?.map((p) => p.gender)).toContain(GenderEnum.NEUTRAL)
    expect(dto.payDispersion).toEqual(
      computePayDispersion(
        model.wageGapDecompositionSnapshot,
        model.payDispersionBasisSnapshot,
      ),
    )
    expect(dto.payDispersionWithoutNeutral).toEqual(
      computePayDispersionWithoutNeutral(model.wageGapDecompositionSnapshot),
    )
    expect(
      dto.payDispersionWithoutNeutral?.employees.some(
        (e) => e.gender === GenderEnum.NEUTRAL,
      ),
    ).toBe(false)
  })
})
