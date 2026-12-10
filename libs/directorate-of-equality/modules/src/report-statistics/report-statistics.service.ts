import { Op } from 'sequelize'

import { Inject, Injectable, NotFoundException } from '@nestjs/common'
import { InjectModel } from '@nestjs/sequelize'

import { Logger, LOGGER_PROVIDER } from '@dmr.is/logging'

import {
  computeSalaryAggregateSnapshot,
  getRegularHourlyWage,
  roundNullable,
} from '../report/lib/compensation-aggregates'
import { GenderEnum } from '../report/models/report.model'
import {
  ReportCriterionModel,
  ReportCriterionTypeEnum,
} from '../report-criterion/models/report-criterion.model'
import { ReportSubCriterionModel } from '../report-criterion/models/report-sub-criterion.model'
import { ReportSubCriterionStepModel } from '../report-criterion/models/report-sub-criterion-step.model'
import {
  ReportEmployeeModel,
  requireComputedScore,
} from '../report-employee/models/report-employee.model'
import { ReportEmployeePersonalCriterionStepModel } from '../report-employee/models/report-employee-personal-criterion-step.model'
import { ReportEmployeeRoleCriterionStepModel } from '../report-employee/models/report-employee-role-criterion-step.model'
import {
  bundlesNeutralWithFemale,
  legacyGender,
} from '../report-result/lib/calculation-version'
import { ReportResultModel } from '../report-result/models/report-result.model'
import { BenefitsBreakdownDto } from './dto/benefits-breakdown.dto'
import { GenderWageGapDto } from './dto/gender-wage-gap.dto'
import { SalaryByGenderAndScoreDto } from './dto/salary-by-gender-and-score.dto'
import { computeBenefitsBreakdown } from './lib/benefits-breakdown'
import {
  buildChartFromEmployeePoints,
  type EmployeeDataPoint,
} from './lib/build-chart'
import { type StatisticsOptions } from './report-statistics.service.interface'
import { IReportStatisticsService } from './report-statistics.service.interface'

const LOGGING_CONTEXT = 'ReportStatisticsService'

@Injectable()
export class ReportStatisticsService implements IReportStatisticsService {
  constructor(
    @Inject(LOGGER_PROVIDER) private readonly logger: Logger,
    @InjectModel(ReportEmployeeModel)
    private readonly reportEmployeeModel: typeof ReportEmployeeModel,
    @InjectModel(ReportCriterionModel)
    private readonly reportCriterionModel: typeof ReportCriterionModel,
    @InjectModel(ReportSubCriterionModel)
    private readonly reportSubCriterionModel: typeof ReportSubCriterionModel,
    @InjectModel(ReportSubCriterionStepModel)
    private readonly reportSubCriterionStepModel: typeof ReportSubCriterionStepModel,
    @InjectModel(ReportEmployeeRoleCriterionStepModel)
    private readonly roleStepModel: typeof ReportEmployeeRoleCriterionStepModel,
    @InjectModel(ReportEmployeePersonalCriterionStepModel)
    private readonly personalStepModel: typeof ReportEmployeePersonalCriterionStepModel,
    @InjectModel(ReportResultModel)
    private readonly reportResultModel: typeof ReportResultModel,
  ) {}

  async getRegularHourlyWageByScoreAll(
    reportId: string,
    options: StatisticsOptions = {},
  ): Promise<SalaryByGenderAndScoreDto> {
    this.logger.debug('Computing base salary by gender and total score', {
      context: LOGGING_CONTEXT,
      reportId,
    })

    const { employees, genderOf } = await this.fetchEmployees(reportId, options)

    const points: EmployeeDataPoint[] = employees.map((e) => ({
      score: requireComputedScore(e),
      regularHourlyWage: getRegularHourlyWage(e),
      gender: genderOf(e.gender),
    }))

    // No tolerance overlay: the ±band it used to shade was the old outlier rule,
    // which no longer decides anything. See `buildChartFromEmployeePoints`.
    return buildChartFromEmployeePoints(points)
  }

  async getRegularHourlyWageByScoreWork(
    reportId: string,
  ): Promise<SalaryByGenderAndScoreDto> {
    this.logger.debug(
      'Computing base salary by gender and work score (excluding PERSONAL)',
      { context: LOGGING_CONTEXT, reportId },
    )

    const { employees, genderOf } = await this.fetchEmployees(reportId)
    const workStepScores = await this.getWorkStepScores(reportId)

    const roleIds = [...new Set(employees.map((e) => e.reportEmployeeRoleId))]
    const roleStepsByRole = await this.getRoleStepsByRole(roleIds)

    const employeeIds = employees.map((e) => e.id)
    const personalStepsByEmployee =
      await this.getPersonalStepsByEmployee(employeeIds)

    const points: EmployeeDataPoint[] = employees.map((e) => {
      const workScore = this.computeEmployeeWorkScore(
        e,
        workStepScores,
        roleStepsByRole,
        personalStepsByEmployee,
      )

      return {
        score: workScore,
        regularHourlyWage: getRegularHourlyWage(e),
        gender: genderOf(e.gender),
      }
    })

    return buildChartFromEmployeePoints(points)
  }

  async getRegularHourlyWageGenderWageGap(
    reportId: string,
  ): Promise<GenderWageGapDto> {
    this.logger.debug('Computing reglulegt tímakaup gender wage gap', {
      context: LOGGING_CONTEXT,
      reportId,
    })

    const { employees, genderOf } = await this.fetchEmployees(reportId)

    const points: EmployeeDataPoint[] = employees.map((e) => ({
      score: 0,
      regularHourlyWage: getRegularHourlyWage(e),
      gender: genderOf(e.gender),
    }))

    return buildWageGapResponse(points)
  }

  /**
   * Viðbótarlaun and aukagreiðslur per gender — **monthly krónur, deliberately
   * NOT divided by greiddar stundir.**
   *
   * ⚠️ An hourly version was written and reverted 2026-08-20. Dividing by hours
   * is right for total pay and wrong for these two components: viðbótarlaun is
   * föst yfirvinna plus bifreiðahlunnindi, and aukagreiðslur are occasional
   * payments. **A fixed car allowance is not earned per hour** — divide it by
   * hours and you get a figure that is not a rate of anything, and that simply
   * falls as someone works more.
   *
   * The question this block answers is "how does the extra pay compare between
   * the genders", as amounts, independent of hours worked — the same comparison
   * the Excel report makes independent of starfshlutfall. An hourly split would
   * answer a different question (decompose the tímakaup into its parts), which
   * has its own appeal but is not this.
   */
  async getBenefitsBreakdown(
    reportId: string,
    options: StatisticsOptions = {},
  ): Promise<BenefitsBreakdownDto> {
    this.logger.debug(
      'Computing benefits breakdown (additional + bonus) by gender',
      { context: LOGGING_CONTEXT, reportId },
    )

    const { employees, genderOf } = await this.fetchEmployees(reportId, options)

    const rows = employees.map((e) => ({
      bonus: e.bonusSalary ?? 0,
      additional: e.additionalSalary,
      gender: genderOf(e.gender),
    }))

    return computeBenefitsBreakdown(rows)
  }

  // ── Private helpers ─────────────────────────────────────────────

  /**
   * The report's employees, and how to group each one by gender.
   *
   * ⚠️ **Version-aware, because these figures are computed live** while the gap
   * beside them is frozen. A report frozen before `v5` counted kynsegin as
   * women, so its live statistics do too — otherwise a regenerated PDF or the
   * admin screen would put women-only averages next to a gap that included
   * kynsegin. See `bundlesNeutralWithFemale`.
   *
   * `excludeNeutral` drops kynsegin rows entirely, for the salary PDF:
   * every figure — totals, counts, buckets, pay components — is then computed
   * as if they did not exist, so none can be worked back by subtraction.
   */
  private async fetchEmployees(
    reportId: string,
    options: StatisticsOptions = {},
  ): Promise<{
    employees: ReportEmployeeModel[]
    genderOf: (gender: GenderEnum) => GenderEnum
  }> {
    const genders = options.excludeNeutral
      ? [GenderEnum.MALE, GenderEnum.FEMALE]
      : [GenderEnum.MALE, GenderEnum.FEMALE, GenderEnum.NEUTRAL]

    const [employees, result] = await Promise.all([
      this.reportEmployeeModel.findAll({
        where: { reportId, gender: { [Op.in]: genders } },
      }),
      this.reportResultModel.findOne({
        where: { reportId },
        attributes: ['calculationVersion'],
      }),
    ])

    if (employees.length === 0) {
      throw new NotFoundException(`No employees found for report "${reportId}"`)
    }

    return {
      employees,
      genderOf: bundlesNeutralWithFemale(result?.calculationVersion)
        ? legacyGender
        : (gender) => gender,
    }
  }

  /**
   * Returns a Map of stepId → score for all steps belonging to
   * non-PERSONAL criteria in this report.
   */
  private async getWorkStepScores(
    reportId: string,
  ): Promise<Map<string, number>> {
    const criteria = await this.reportCriterionModel.findAll({
      where: {
        reportId,
        type: { [Op.ne]: ReportCriterionTypeEnum.PERSONAL },
      },
    })

    const subCriteria = await this.reportSubCriterionModel.findAll({
      where: {
        reportCriterionId: { [Op.in]: criteria.map((c) => c.id) },
      },
    })

    const steps = await this.reportSubCriterionStepModel.findAll({
      where: {
        reportSubCriterionId: { [Op.in]: subCriteria.map((sc) => sc.id) },
      },
    })

    return new Map(steps.map((s) => [s.id, s.score]))
  }

  /** Returns roleId → Set<stepId> for all role-criterion-step links. */
  private async getRoleStepsByRole(
    roleIds: string[],
  ): Promise<Map<string, Set<string>>> {
    const links = await this.roleStepModel.findAll({
      where: { reportEmployeeRoleId: { [Op.in]: roleIds } },
    })

    const map = new Map<string, Set<string>>()
    for (const link of links) {
      let set = map.get(link.reportEmployeeRoleId)
      if (!set) {
        set = new Set()
        map.set(link.reportEmployeeRoleId, set)
      }
      set.add(link.reportSubCriterionStepId)
    }
    return map
  }

  /** Returns employeeId → Set<stepId> for all personal-criterion-step links. */
  private async getPersonalStepsByEmployee(
    employeeIds: string[],
  ): Promise<Map<string, Set<string>>> {
    const links = await this.personalStepModel.findAll({
      where: { reportEmployeeId: { [Op.in]: employeeIds } },
    })

    const map = new Map<string, Set<string>>()
    for (const link of links) {
      let set = map.get(link.reportEmployeeId)
      if (!set) {
        set = new Set()
        map.set(link.reportEmployeeId, set)
      }
      set.add(link.reportSubCriterionStepId)
    }
    return map
  }

  /** Computes a single employee's work score (non-PERSONAL steps only). */
  private computeEmployeeWorkScore(
    employee: ReportEmployeeModel,
    workStepScores: Map<string, number>,
    roleStepsByRole: Map<string, Set<string>>,
    personalStepsByEmployee: Map<string, Set<string>>,
  ): number {
    const stepIds = new Set<string>()

    const rSteps = roleStepsByRole.get(employee.reportEmployeeRoleId)
    if (rSteps) {
      for (const id of rSteps) {
        if (workStepScores.has(id)) stepIds.add(id)
      }
    }

    const pSteps = personalStepsByEmployee.get(employee.id)
    if (pSteps) {
      for (const id of pSteps) {
        if (workStepScores.has(id)) stepIds.add(id)
      }
    }

    let workScore = 0
    for (const stepId of stepIds) {
      workScore += workStepScores.get(stepId) ?? 0
    }
    return workScore
  }
}

// ── Pure computation helpers ────────────────────────────────────────

function buildWageGapResponse(points: EmployeeDataPoint[]): GenderWageGapDto {
  const count = (gender: GenderEnum) =>
    points.filter((point) => point.gender === gender).length
  const snapshot = computeSalaryAggregateSnapshot(
    points.map((point) => ({
      gender: point.gender,
      salary: point.regularHourlyWage,
    })),
  )
  const neutralCount = count(GenderEnum.NEUTRAL)

  return {
    maleAverageSalary: Math.round(snapshot.male.average ?? 0),
    femaleAverageSalary: Math.round(snapshot.female.average ?? 0),
    overallAverageSalary: Math.round(snapshot.overall.average ?? 0),
    maleMedianSalary: Math.round(snapshot.male.median ?? 0),
    femaleMedianSalary: Math.round(snapshot.female.median ?? 0),
    overallMedianSalary: Math.round(snapshot.overall.median ?? 0),
    // Men vs women — kynsegin are compared with men separately (v5).
    averageWageGapPercent: roundNullable(
      snapshot.salaryDifferences.maleFemale,
      1,
    ),
    maleCount: count(GenderEnum.MALE),
    femaleCount: count(GenderEnum.FEMALE),
    neutralAverageSalary:
      neutralCount > 0 && snapshot.neutral.average !== null
        ? Math.round(snapshot.neutral.average)
        : null,
    neutralMedianSalary:
      neutralCount > 0 && snapshot.neutral.median !== null
        ? Math.round(snapshot.neutral.median)
        : null,
    neutralCount,
  }
}
