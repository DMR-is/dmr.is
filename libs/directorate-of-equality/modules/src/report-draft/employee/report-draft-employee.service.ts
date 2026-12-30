import { Order } from 'sequelize'

import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common'
import { InjectModel } from '@nestjs/sequelize'

import { Logger, LOGGER_PROVIDER } from '@dmr.is/logging'
import { PagingQuery } from '@dmr.is/shared-dto'
import {
  generatePaging,
  getLimitAndOffset,
} from '@dmr.is/utils-server/serverUtils'

import { CompanyDto } from '../../company/dto/company.dto'
import { ReportModel } from '../../report/models/report.model'
import { ReportEmployeeModel } from '../../report-employee/models/report-employee.model'
import { ReportEmployeeOutlierModel } from '../../report-employee/models/report-employee-outlier.model'
import { ReportEmployeePersonalCriterionStepModel } from '../../report-employee/models/report-employee-personal-criterion-step.model'
import { ReportEmployeeRoleModel } from '../../report-employee/models/report-employee-role.model'
import { IReportDraftService } from '../draft/report-draft.service.interface'
import { EmployeeChangeDataDto } from '../sync/dto/change-employee.dto'
import { DraftEmployeeWithStepsDto } from './dto/draft-employee-with-steps.dto'
import { GetDraftEmployeesResponseDto } from './dto/get-draft-employees-response.dto'
import { GetDraftEmployeesWithStepsResponseDto } from './dto/get-draft-employees-with-steps-response.dto'
import { IReportDraftEmployeeService } from './report-draft-employee.service.interface'

const LOGGING_CONTEXT = 'ReportDraftEmployeeService'

/** Editable employee columns — `ordinal`, `score`, `reportId` are never patched. */
const EMPLOYEE_PATCH_KEYS = [
  'reportEmployeeRoleId',
  'gender',
  'field',
  'department',
  'startDate',
  'paidHours',
  'baseSalary',
  'additionalFixedOvertime',
  'additionalFixedCarAllowance',
  'additionalFixedOther',
  'bonusOccasionalOvertime',
  'bonusOccasionalCarAllowance',
  'bonusOther',
] as const

/**
 * Employees are listed grouped by role: role title first, then the employee's
 * ordinal within the report — which is what the "report identifier + index"
 * printed on a row resolves to, the identifier being constant across a single
 * report's employees. The sort has to happen in the query, not on the mapped
 * page, or pagination would slice an unordered set.
 */
const EMPLOYEE_ORDER: Order = [
  [{ model: ReportEmployeeRoleModel, as: 'role' }, 'title', 'ASC'],
  ['ordinal', 'ASC'],
]

/**
 * Joins the employee's role purely so `EMPLOYEE_ORDER` can sort on its title —
 * no columns are selected, and the FK is NOT NULL so the inner join never
 * drops a row (nor does it widen the `findAndCountAll` count, the relation
 * being many-to-one).
 */
const EMPLOYEE_ROLE_ORDER_INCLUDE = {
  model: ReportEmployeeRoleModel,
  as: 'role',
  attributes: [],
  required: true,
}

/** Fields an employee CREATE must supply (the non-nullable columns). */
const EMPLOYEE_REQUIRED_KEYS = [
  'reportEmployeeRoleId',
  'gender',
  'startDate',
  'paidHours',
  'baseSalary',
] as const

@Injectable()
export class ReportDraftEmployeeService implements IReportDraftEmployeeService {
  constructor(
    @Inject(LOGGER_PROVIDER) private readonly logger: Logger,
    @Inject(IReportDraftService)
    private readonly reportDraftService: IReportDraftService,
    @InjectModel(ReportEmployeeModel)
    private readonly employeeModel: typeof ReportEmployeeModel,
    @InjectModel(ReportEmployeeRoleModel)
    private readonly roleModel: typeof ReportEmployeeRoleModel,
    @InjectModel(ReportEmployeePersonalCriterionStepModel)
    private readonly personalStepModel: typeof ReportEmployeePersonalCriterionStepModel,
    @InjectModel(ReportEmployeeOutlierModel)
    private readonly outlierModel: typeof ReportEmployeeOutlierModel,
  ) {}

  async listEmployees(
    providerId: string,
    company: CompanyDto,
    query: PagingQuery,
  ): Promise<GetDraftEmployeesResponseDto> {
    const report = await this.reportDraftService.findOwnedDraft(
      providerId,
      company,
    )

    const { limit, offset } = getLimitAndOffset(query)

    const { rows, count } = await this.employeeModel.findAndCountAll({
      where: { reportId: report.id },
      include: [EMPLOYEE_ROLE_ORDER_INCLUDE],
      order: EMPLOYEE_ORDER,
      limit,
      offset,
    })

    const employees = rows.map((row) => ReportEmployeeModel.fromModel(row))
    const paging = generatePaging(employees, query.page, query.pageSize, count)

    return { employees, paging }
  }

  /**
   * Same page as `listEmployees` — same ordering — with each employee's
   * personal step assignments inlined. The step lookup is a single query scoped
   * to the ids on the current page, so the query count is constant in the page
   * size rather than one request per employee (which is what the portal was
   * doing against `GET …/draft/employees/:employeeId/steps`).
   */
  async listEmployeesWithSteps(
    providerId: string,
    company: CompanyDto,
    query: PagingQuery,
  ): Promise<GetDraftEmployeesWithStepsResponseDto> {
    const report = await this.reportDraftService.findOwnedDraft(
      providerId,
      company,
    )

    const { limit, offset } = getLimitAndOffset(query)

    const { rows, count } = await this.employeeModel.findAndCountAll({
      where: { reportId: report.id },
      include: [EMPLOYEE_ROLE_ORDER_INCLUDE],
      order: EMPLOYEE_ORDER,
      limit,
      offset,
    })

    const stepIdsByEmployeeId = await this.loadPersonalStepIds(
      rows.map((row) => row.id),
    )
    const roleTitleById = await this.loadRoleTitles(report.id)

    const employees: DraftEmployeeWithStepsDto[] = rows.map((row) => ({
      ...ReportEmployeeModel.fromModel(row),
      // reportEmployeeRoleId is a NOT NULL FK into this report's roles, so the
      // lookup always resolves; the fallback only guards a torn read.
      roleTitle: roleTitleById.get(row.reportEmployeeRoleId) ?? '',
      stepIds: stepIdsByEmployeeId.get(row.id) ?? [],
    }))
    const paging = generatePaging(employees, query.page, query.pageSize, count)

    return { employees, paging }
  }

  /**
   * Personal step ids grouped by employee id, for the given employees only.
   * Employees with no personal steps are absent from the map (the caller
   * defaults them to `[]`).
   */
  private async loadPersonalStepIds(
    employeeIds: string[],
  ): Promise<Map<string, string[]>> {
    const grouped = new Map<string, string[]>()
    if (employeeIds.length === 0) {
      return grouped
    }

    const rows = await this.personalStepModel.findAll({
      where: { reportEmployeeId: employeeIds },
      attributes: ['reportEmployeeId', 'reportSubCriterionStepId'],
    })

    for (const row of rows) {
      const existing = grouped.get(row.reportEmployeeId)
      if (existing) {
        existing.push(row.reportSubCriterionStepId)
      } else {
        grouped.set(row.reportEmployeeId, [row.reportSubCriterionStepId])
      }
    }

    return grouped
  }

  /**
   * Role titles of the report, keyed by role id. One bounded query — a report
   * carries at most `MAX_ROLES` (100) of them — rather than selecting the title
   * through `EMPLOYEE_ROLE_ORDER_INCLUDE`, which joins for ordering only.
   */
  private async loadRoleTitles(reportId: string): Promise<Map<string, string>> {
    const rows = await this.roleModel.findAll({
      where: { reportId },
      attributes: ['id', 'title'],
    })

    return new Map(rows.map((row) => [row.id, row.title]))
  }

  /**
   * Highest ordinal currently in the report (0 if empty). The sync service
   * reads this once and hands out incrementing ordinals across the batch, so
   * bulk-created employees don't each run their own `max()` query.
   */
  async getMaxOrdinal(report: ReportModel): Promise<number> {
    const max = (await this.employeeModel.max('ordinal', {
      where: { reportId: report.id },
    })) as number | null
    return max ?? 0
  }

  /**
   * Upserts employees from sync CREATE commands. Each `id` is the client-minted
   * PK: a repeated CREATE updates the row in place, keeping its ordinal, rather
   * than duplicating it. `score` stays NULL — derived at submit.
   */
  async createEmployees(
    report: ReportModel,
    commands: { id: string; data: EmployeeChangeDataDto }[],
    lastOrdinal: number,
  ): Promise<void> {
    for (const { data } of commands) {
      for (const key of EMPLOYEE_REQUIRED_KEYS) {
        if (data[key] === undefined || data[key] === null) {
          throw new BadRequestException(`Employee CREATE requires "${key}"`)
        }
      }
    }
    await this.assertRolesInReport(
      report.id,
      commands.map(({ data }) => data.reportEmployeeRoleId as string),
    )

    const existingRows = await this.employeeModel.findAll({
      where: { id: commands.map(({ id }) => id) },
    })
    const existingById = new Map(existingRows.map((row) => [row.id, row]))
    const foreign = existingRows.find((row) => row.reportId !== report.id)
    if (foreign) {
      throw new BadRequestException(
        `Employee "${foreign.id}" belongs to a different report`,
      )
    }

    const newRows = new Map<string, Record<string, unknown>>()
    for (const [index, { id, data }] of commands.entries()) {
      const patch = this.buildColumnPatch(data)
      const existing = existingById.get(id)
      const pending = newRows.get(id)
      if (existing) {
        await existing.update(patch)
      } else if (pending) {
        Object.assign(pending, patch)
      } else {
        newRows.set(id, {
          id,
          reportId: report.id,
          ordinal: lastOrdinal + index + 1,
          score: null,
          ...patch,
        })
      }
    }
    if (newRows.size > 0) {
      await this.employeeModel.bulkCreate(
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        [...newRows.values()] as any,
      )
    }

    this.logger.info(
      `Synced ${commands.length} draft employee(s) (create, ${newRows.size} new)`,
      { context: LOGGING_CONTEXT, reportId: report.id },
    )
  }

  /** Patches an employee from a sync UPDATE command (PATCH semantics). */
  async updateEmployee(
    report: ReportModel,
    id: string,
    data: EmployeeChangeDataDto,
  ): Promise<void> {
    const row = await this.findOwnedEmployee(report.id, id)

    if (data.reportEmployeeRoleId !== undefined) {
      await this.assertRolesInReport(report.id, [data.reportEmployeeRoleId])
    }

    const patch = this.buildColumnPatch(data)
    if (Object.keys(patch).length > 0) {
      await row.update(patch)
    }
  }

  /**
   * Removes an employee and the rows that reference it (personal step
   * assignments, outlier-group membership) — no DB cascade. Atomic under the
   * sync request transaction.
   */
  async removeEmployee(report: ReportModel, id: string): Promise<void> {
    const row = await this.findOwnedEmployee(report.id, id)

    await this.personalStepModel.destroy({ where: { reportEmployeeId: id } })
    await this.outlierModel.destroy({ where: { reportEmployeeId: id } })
    await row.destroy()
  }

  /** Builds a Sequelize patch of the editable columns present in `data`. */
  private buildColumnPatch(
    data: EmployeeChangeDataDto,
  ): Record<string, unknown> {
    const patch: Record<string, unknown> = {}
    for (const key of EMPLOYEE_PATCH_KEYS) {
      if (data[key] !== undefined) {
        patch[key] = data[key]
      }
    }
    return patch
  }

  /** Loads an employee and asserts it belongs to the given (owned) draft. */
  private async findOwnedEmployee(
    reportId: string,
    employeeId: string,
  ): Promise<ReportEmployeeModel> {
    const row = await this.employeeModel.findOne({
      where: { id: employeeId, reportId },
    })
    if (!row) {
      throw new NotFoundException(`Employee "${employeeId}" not found`)
    }
    return row
  }

  /** Rejects role ids that do not belong to the report (400). */
  private async assertRolesInReport(
    reportId: string,
    roleIds: string[],
  ): Promise<void> {
    const unique = [...new Set(roleIds)]
    const roles = await this.roleModel.findAll({
      where: { id: unique, reportId },
      attributes: ['id'],
    })
    const found = new Set(roles.map((role) => role.id))
    const missing = unique.find((id) => !found.has(id?.toLowerCase()))
    if (missing !== undefined) {
      throw new BadRequestException(
        `Role "${missing}" does not belong to this report`,
      )
    }
  }
}
