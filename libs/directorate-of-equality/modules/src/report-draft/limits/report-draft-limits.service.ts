import { BadRequestException, Injectable } from '@nestjs/common'
import { InjectModel } from '@nestjs/sequelize'

import {
  collectCapacityIssues,
  collectSubCriteriaCapacityIssues,
} from '../../report/lib/employee-scores'
import {
  PayloadIssueBag,
  PayloadIssueScope,
} from '../../report/lib/parsed-payload-issues'
import { ReportModel } from '../../report/models/report.model'
import {
  ReportCriterionModel,
  ReportCriterionTypeEnum,
} from '../../report-criterion/models/report-criterion.model'
import { ReportSubCriterionModel } from '../../report-criterion/models/report-sub-criterion.model'
import { ReportSubCriterionStepModel } from '../../report-criterion/models/report-sub-criterion-step.model'
import { ReportEmployeeModel } from '../../report-employee/models/report-employee.model'
import { ReportEmployeeRoleModel } from '../../report-employee/models/report-employee-role.model'
import { ReportOutlierGroupModel } from '../../report-employee/models/report-outlier-group.model'
import { MAX_STEPS } from '../../report-excel/workbook.schema'
import { MAX_OUTLIER_GROUPS } from './draft-limits'
import {
  DraftSize,
  IReportDraftLimitsService,
} from './report-draft-limits.service.interface'

@Injectable()
export class ReportDraftLimitsService implements IReportDraftLimitsService {
  constructor(
    @InjectModel(ReportCriterionModel)
    private readonly criterionModel: typeof ReportCriterionModel,
    @InjectModel(ReportSubCriterionModel)
    private readonly subCriterionModel: typeof ReportSubCriterionModel,
    @InjectModel(ReportSubCriterionStepModel)
    private readonly stepModel: typeof ReportSubCriterionStepModel,
    @InjectModel(ReportEmployeeRoleModel)
    private readonly roleModel: typeof ReportEmployeeRoleModel,
    @InjectModel(ReportEmployeeModel)
    private readonly employeeModel: typeof ReportEmployeeModel,
    @InjectModel(ReportOutlierGroupModel)
    private readonly outlierGroupModel: typeof ReportOutlierGroupModel,
  ) {}

  async measure(report: ReportModel): Promise<DraftSize> {
    const where = { reportId: report.id }
    const criteria = await this.criterionModel.findAll({
      where,
      attributes: ['id', 'title', 'type'],
    })
    const subCriteria = await this.subCriterionModel.findAll({
      where: { reportCriterionId: criteria.map((c) => c.id) },
      attributes: ['id', 'reportCriterionId'],
    })
    const steps = await this.stepModel.findAll({
      where: { reportSubCriterionId: subCriteria.map((sub) => sub.id) },
      attributes: ['reportSubCriterionId'],
    })
    const subsByCriterion = countBy(subCriteria, (s) => s.reportCriterionId)

    return {
      criteria: criteria.map(({ id, title, type }) => ({
        id,
        title,
        type,
        subCriteria: subsByCriterion.get(id) ?? 0,
      })),
      stepsBySubCriterion: countBy(steps, (s) => s.reportSubCriterionId),
      roles: await this.roleModel.count({ where }),
      employees: await this.employeeModel.count({ where }),
      outlierGroups: await this.outlierGroupModel.count({ where }),
    }
  }

  async assertWithinLimits(
    report: ReportModel,
    before: DraftSize,
  ): Promise<void> {
    const after = await this.measure(report)
    const issues = new PayloadIssueBag()

    // A count that has not grown is passed as 0, which is within every limit.
    const grown = (now: number, then: number) => (now > then ? now : 0)
    collectCapacityIssues(
      {
        criteria: {
          length: grown(after.criteria.length, before.criteria.length),
        },
        roles: { length: grown(after.roles, before.roles) },
        employees: { length: grown(after.employees, before.employees) },
      },
      issues,
    )
    if (this.subCriteriaHaveGrown(after, before)) {
      collectSubCriteriaCapacityIssues(
        after.criteria.map((c) => ({
          ...c,
          subCriteria: { length: c.subCriteria },
        })),
        issues,
      )
    }
    for (const [id, count] of after.stepsBySubCriterion) {
      if (grown(count, before.stepsBySubCriterion.get(id) ?? 0) > MAX_STEPS) {
        issues.add(
          PayloadIssueScope.SUB_CRITERIA,
          `Að hámarki ${MAX_STEPS} þrep eru leyfð á hvert undirviðmið; fjöldi var ${count}`,
        )
      }
    }
    if (grown(after.outlierGroups, before.outlierGroups) > MAX_OUTLIER_GROUPS) {
      issues.add(
        PayloadIssueScope.EMPLOYEES,
        `Að hámarki ${MAX_OUTLIER_GROUPS} hópar frávika eru leyfðir; fjöldi var ${after.outlierGroups}`,
      )
    }

    if (issues.hasIssues) {
      throw new BadRequestException(issues.messages)
    }
  }

  /** On any one criterion, in total, or among the personal ones. */
  private subCriteriaHaveGrown(after: DraftSize, before: DraftSize): boolean {
    const total = ({ criteria }: DraftSize, type?: ReportCriterionTypeEnum) =>
      criteria
        .filter((c) => type === undefined || c.type === type)
        .reduce((sum, c) => sum + c.subCriteria, 0)
    const previous = new Map(before.criteria.map((c) => [c.id, c.subCriteria]))
    const { PERSONAL } = ReportCriterionTypeEnum

    return (
      total(after) > total(before) ||
      total(after, PERSONAL) > total(before, PERSONAL) ||
      after.criteria.some((c) => c.subCriteria > (previous.get(c.id) ?? 0))
    )
  }
}

function countBy<T>(rows: T[], key: (row: T) => string): Map<string, number> {
  const counts = new Map<string, number>()
  for (const row of rows) {
    counts.set(key(row), (counts.get(key(row)) ?? 0) + 1)
  }
  return counts
}
