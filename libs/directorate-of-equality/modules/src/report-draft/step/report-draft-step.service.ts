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
import { deriveStepScores } from '../../report-excel/workbook.schema'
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
      const { subCriterionId, order, description } = data
      if (
        !subCriterionId ||
        [order, description].some((v) => v === undefined || v === null)
      ) {
        throw new BadRequestException(
          'Step CREATE requires subCriterionId, order and description',
        )
      }
      return {
        id,
        reportSubCriterionId: subCriterionId.toLowerCase(),
        values: { order, description },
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
        // The score is a placeholder: `recomputeScores` runs before the batch
        // commits.
        newRows.set(id, { id, reportSubCriterionId, ...values, score: 0 })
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

  async recomputeScores(
    report: ReportModel,
    submittedWeights: ReadonlyMap<string, number>,
  ): Promise<void> {
    const criteria = await this.criterionModel.findAll({
      where: { reportId: report.id },
      attributes: ['id'],
    })
    const subCriteria = await this.subCriterionModel.findAll({
      where: { reportCriterionId: criteria.map((criterion) => criterion.id) },
      attributes: ['id', 'weight'],
    })
    const steps = await this.stepModel.findAll({
      where: { reportSubCriterionId: subCriteria.map((sub) => sub.id) },
      attributes: ['id', 'reportSubCriterionId', 'order'],
    })

    const scores = deriveStepScores(
      subCriteria.map((sub) => ({
        id: sub.id,
        weight: submittedWeights.get(sub.id) ?? sub.weight,
      })),
      steps,
    )
    // One update per distinct score: scales of the same length and weight share
    // theirs, so a full draft needs far fewer statements than it has steps.
    const idsByScore = new Map<number, string[]>()
    for (const [id, score] of scores) {
      const ids = idsByScore.get(score)
      if (ids) {
        ids.push(id)
      } else {
        idsByScore.set(score, [id])
      }
    }
    for (const [score, ids] of idsByScore) {
      await this.stepModel.update({ score }, { where: { id: ids } })
    }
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
