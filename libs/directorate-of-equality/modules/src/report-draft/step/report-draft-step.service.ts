import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common'
import { InjectModel } from '@nestjs/sequelize'

import { Logger, LOGGER_PROVIDER } from '@dmr.is/logging'

import { CompanyDto } from '../../company/dto/company.dto'
import { ReportModel } from '../../report/models/report.model'
import { ReportSubCriterionStepDto } from '../../report-criterion/dto/report-sub-criterion-step.dto'
import { ReportCriterionModel } from '../../report-criterion/models/report-criterion.model'
import { ReportSubCriterionModel } from '../../report-criterion/models/report-sub-criterion.model'
import { ReportSubCriterionStepModel } from '../../report-criterion/models/report-sub-criterion-step.model'
import { ReportEmployeePersonalCriterionStepModel } from '../../report-employee/models/report-employee-personal-criterion-step.model'
import { ReportEmployeeRoleCriterionStepModel } from '../../report-employee/models/report-employee-role-criterion-step.model'
import { IReportDraftService } from '../draft/report-draft.service.interface'
import { StepChangeDataDto } from '../sync/dto/change-step.dto'
import { IReportDraftStepService } from './report-draft-step.service.interface'

const LOGGING_CONTEXT = 'ReportDraftStepService'

@Injectable()
export class ReportDraftStepService implements IReportDraftStepService {
  constructor(
    @Inject(LOGGER_PROVIDER) private readonly logger: Logger,
    @Inject(IReportDraftService)
    private readonly reportDraftService: IReportDraftService,
    @InjectModel(ReportCriterionModel)
    private readonly criterionModel: typeof ReportCriterionModel,
    @InjectModel(ReportSubCriterionModel)
    private readonly subCriterionModel: typeof ReportSubCriterionModel,
    @InjectModel(ReportSubCriterionStepModel)
    private readonly stepModel: typeof ReportSubCriterionStepModel,
    @InjectModel(ReportEmployeeRoleCriterionStepModel)
    private readonly roleStepModel: typeof ReportEmployeeRoleCriterionStepModel,
    @InjectModel(ReportEmployeePersonalCriterionStepModel)
    private readonly personalStepModel: typeof ReportEmployeePersonalCriterionStepModel,
  ) {}

  async listSteps(
    providerId: string,
    company: CompanyDto,
    subCriterionId: string,
  ): Promise<ReportSubCriterionStepDto[]> {
    const report = await this.reportDraftService.findOwnedDraft(
      providerId,
      company,
    )
    await this.assertSubCriteriaInReport(report.id, [subCriterionId])

    const rows = await this.stepModel.findAll({
      where: { reportSubCriterionId: subCriterionId },
      order: [['order', 'ASC']],
    })

    return rows.map((row) => ReportSubCriterionStepModel.fromModel(row))
  }

  /**
   * Upserts scoring steps from sync CREATE commands, each under its parent. A
   * repeated CREATE updates the row in place.
   */
  async createSteps(
    report: ReportModel,
    commands: { id: string; data: StepChangeDataDto }[],
  ): Promise<void> {
    const steps = commands.map(({ id, data }) => {
      const { subCriterionId, order, description, score } = data
      if (
        !subCriterionId ||
        order === undefined ||
        description === undefined ||
        score === undefined
      ) {
        throw new BadRequestException(
          'Step CREATE requires subCriterionId, order, description and score',
        )
      }
      return {
        id,
        reportSubCriterionId: subCriterionId.toLowerCase(),
        values: { order, description, score },
      }
    })
    await this.assertSubCriteriaInReport(
      report.id,
      steps.map((step) => step.reportSubCriterionId),
    )

    const existingRows = await this.stepModel.findAll({
      where: { id: steps.map((step) => step.id) },
    })
    const existingById = new Map(existingRows.map((row) => [row.id, row]))
    const newRows = new Map<string, Record<string, unknown>>()
    for (const { id, reportSubCriterionId, values } of steps) {
      const existing = existingById.get(id)
      const pending = newRows.get(id)
      const parentId =
        existing?.reportSubCriterionId ?? pending?.reportSubCriterionId
      if (parentId !== undefined && parentId !== reportSubCriterionId) {
        throw new BadRequestException(
          `Step "${id}" belongs to a different sub-criterion`,
        )
      }
      if (existing) {
        await existing.update(values)
      } else {
        newRows.set(id, { id, reportSubCriterionId, ...values })
      }
    }
    if (newRows.size > 0) {
      await this.stepModel.bulkCreate(
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        [...newRows.values()] as any,
      )
    }

    this.logger.info(
      `Synced ${steps.length} draft step(s) (create, ${newRows.size} new)`,
      { context: LOGGING_CONTEXT, reportId: report.id },
    )
  }

  /** Patches a scoring step from a sync UPDATE command (PATCH semantics). */
  async updateStep(
    report: ReportModel,
    id: string,
    data: StepChangeDataDto,
  ): Promise<void> {
    const row = await this.findOwnedStep(report.id, id)

    const patch: Record<string, unknown> = {}
    if (data.order !== undefined) {
      patch.order = data.order
    }
    if (data.description !== undefined) {
      patch.description = data.description
    }
    if (data.score !== undefined) {
      patch.score = data.score
    }

    if (Object.keys(patch).length > 0) {
      await row.update(patch)
    }
  }

  /**
   * Removes a scoring step and the role/employee assignments pointing at it.
   * Atomic under the sync request transaction.
   */
  async removeStep(report: ReportModel, id: string): Promise<void> {
    const row = await this.findOwnedStep(report.id, id)

    await this.roleStepModel.destroy({
      where: { reportSubCriterionStepId: id },
    })
    await this.personalStepModel.destroy({
      where: { reportSubCriterionStepId: id },
    })

    await row.destroy()
  }

  /** Asserts the sub-criteria resolve, via their criteria, to the draft. */
  private async assertSubCriteriaInReport(
    reportId: string,
    subCriterionIds: string[],
  ): Promise<void> {
    const unique = [...new Set(subCriterionIds)]
    const subs = await this.subCriterionModel.findAll({
      where: { id: unique },
      attributes: ['id', 'reportCriterionId'],
    })
    const criteria = await this.criterionModel.findAll({
      where: {
        id: [...new Set(subs.map((sub) => sub.reportCriterionId))],
        reportId,
      },
      attributes: ['id'],
    })
    const criterionIds = new Set(criteria.map((criterion) => criterion.id))
    const found = new Set(
      subs
        .filter((sub) => criterionIds.has(sub.reportCriterionId))
        .map((sub) => sub.id),
    )
    const missing = unique.find((id) => !found.has(id.toLowerCase()))
    if (missing !== undefined) {
      throw new BadRequestException(
        `Sub-criterion "${missing}" does not belong to this report`,
      )
    }
  }

  /** Loads a step and asserts it resolves, via its parents, to the draft. */
  private async findOwnedStep(
    reportId: string,
    stepId: string,
  ): Promise<ReportSubCriterionStepModel> {
    const row = await this.stepModel.findByPk(stepId)
    if (!row) {
      throw new NotFoundException(`Step "${stepId}" not found`)
    }
    await this.assertSubCriteriaInReport(reportId, [row.reportSubCriterionId])
    return row
  }
}
