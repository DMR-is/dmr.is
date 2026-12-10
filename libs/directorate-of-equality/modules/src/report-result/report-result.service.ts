import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common'
import { InjectModel } from '@nestjs/sequelize'

import { Logger, LOGGER_PROVIDER } from '@dmr.is/logging'

import { CONFIG_KEYS, readNumericConfig } from '../config/lib/numeric-config'
import { ConfigModel } from '../config/models/config.model'
import {
  computeCompensationAggregates,
  getRegularHourlyWage,
  roundSalaryResultSnapshot,
} from '../report/lib/compensation-aggregates'
import { computeSalaryAnalysisCore } from '../report/lib/salary-analysis-core'
import { ReportModel, ReportTypeEnum } from '../report/models/report.model'
import {
  ReportEmployeeModel,
  requireComputedScore,
} from '../report-employee/models/report-employee.model'
import { ReportResultDto } from './dto/report-result.dto'
import { REPORT_RESULT_CALCULATION_VERSION } from './lib/calculation-version'
import {
  type ReportResultCreateAttributes,
  ReportResultModel,
} from './models/report-result.model'
import { IReportResultService } from './report-result.service.interface'

const LOGGING_CONTEXT = 'ReportResultService'
/**
 * Calculation version history (`REPORT_RESULT_CALCULATION_VERSION`, in
 * `lib/calculation-version.ts`).
 *
 * `v5` = kynsegin as a third gender. Until now NEUTRAL was counted with women
 * everywhere (M vs F+N). From `v5`:
 * - the binding decomposition is men vs women only — kynsegin are removed
 *   before the fit, so they can never be in the lágmarksmengi;
 * - `salarySnapshot` keeps `female` and `neutral` apart;
 * - two new snapshots: `neutralComparisonSnapshot` (men vs kynsegin, for
 *   information) and `payDispersionBasisSnapshot` (the gender-blind fit
 *   ábendingar are measured against).
 * No backfill: `v4` rows keep their bundled figures, and readers
 * tell them apart by this marker and the NULL snapshots. With no kynsegin in a
 * report every figure is the same under both versions.
 * See `apps/directorate-of-equality-api/docs/launagreining.md` §11.
 *
 * `v4` = launaliðir 2.0. Regluleg laun narrowed from
 * `grunnlaun + viðbótarlaun + aukagreiðslur` to `grunnlaun + viðbótarlaun`,
 * with `greiddar stundir` narrowed to match (fixed overtime in, incidental
 * out). The snapshot SHAPE is unchanged from v3 — only the arithmetic behind
 * every figure in it moved, which is exactly the case a version marker exists
 * for: a v3 row deserialises perfectly and is simply **not comparable**.
 * Anyone with incidental pay shows a lower tímakaup than the same input
 * produced under v3. See `.plans/doe/plan-launalidir-2-0.md`.
 *
 * `v3` = two-directional lágmarksmengi. The snapshot's per-employee
 * `isCorrectable` became `widensGap` with a wider meaning (carries the gap on
 * either side of the line, not just liftable), `correctableCount` became
 * `gapCarrierCount`, and two fields were added. A v2 row deserialises with the
 * old field names, so the marker is what makes that diagnosable rather than
 * silently `undefined`.
 *
 * `v2` = reglulegt tímakaup. `v1` evaluated FTE-adjusted monthly salary
 * (`baseSalary / workRatio`) and stored separate base/full snapshots; the two
 * are not comparable, and no v1 row survived the migration that introduced
 * `paid_hours`.
 */

@Injectable()
export class ReportResultService implements IReportResultService {
  constructor(
    @Inject(LOGGER_PROVIDER) private readonly logger: Logger,
    @InjectModel(ReportModel)
    private readonly reportModel: typeof ReportModel,
    @InjectModel(ReportEmployeeModel)
    private readonly reportEmployeeModel: typeof ReportEmployeeModel,
    @InjectModel(ReportResultModel)
    private readonly reportResultModel: typeof ReportResultModel,
    @InjectModel(ConfigModel)
    private readonly configModel: typeof ConfigModel,
  ) {}

  async getByReportId(reportId: string): Promise<ReportResultDto> {
    const result = await this.reportResultModel.findOne({
      where: { reportId },
    })

    if (!result) {
      throw new NotFoundException(
        `Report result for report "${reportId}" not found`,
      )
    }

    return result.fromModel()
  }

  async createForReport(reportId: string): Promise<ReportResultDto> {
    this.logger.info(`Creating persisted result for report "${reportId}"`, {
      context: LOGGING_CONTEXT,
      reportId,
    })

    const report = await this.reportModel.findOne({ where: { id: reportId } })

    if (!report) {
      throw new NotFoundException(`Report "${reportId}" not found`)
    }

    if (report.type !== ReportTypeEnum.SALARY) {
      throw new BadRequestException(
        `Report "${reportId}" must be a SALARY report to create a report result`,
      )
    }

    const existingResult = await this.reportResultModel.findOne({
      where: { reportId },
    })

    if (existingResult) {
      throw new ConflictException(
        `Report result for report "${reportId}" already exists`,
      )
    }

    // Ordered so the lágmarksmengi is a pure function of the data. The
    // selection walk breaks |contributionLog| ties by ordinal, which only
    // helps if the rows arrive in a stable order — an unordered findAll lets
    // Postgres heap order decide, and it can differ between the preview
    // request and the submit request for the same report.
    const employees = await this.reportEmployeeModel.findAll({
      where: { reportId },
      order: [['ordinal', 'ASC']],
    })

    if (employees.length === 0) {
      throw new NotFoundException(`No employees found for report "${reportId}"`)
    }

    const threshold = await readNumericConfig(
      this.configModel,
      CONFIG_KEYS.SALARY_DIFFERENCE_THRESHOLD_PERCENT,
    )

    const aggregates = computeCompensationAggregates({
      employees: employees.map((employee) => ({
        reportEmployeeRoleId: employee.reportEmployeeRoleId,
        score: requireComputedScore(employee),
        gender: employee.gender,
        paidHours: employee.paidHours,
        baseSalary: employee.baseSalary,
        additionalSalary: employee.additionalSalary,
      })),
    })
    // The decomposition runs on the same employee rows as the aggregates, so
    // the two figures a reviewer sees can never disagree about who was counted.
    // One entry point for the binding gap, the kynsegin comparison and the
    // ábendingar basis — the same one the previews call.
    const core = computeSalaryAnalysisCore({
      employees: employees.map((employee) => ({
        ordinal: employee.ordinal,
        gender: employee.gender,
        score: requireComputedScore(employee),
        hourlyWage: getRegularHourlyWage(employee),
      })),
      benchmarkPercent: threshold,
    })

    const resultValues = {
      reportId,
      salaryDifferenceThresholdPercent: threshold,
      calculationVersion: REPORT_RESULT_CALCULATION_VERSION,
      salarySnapshot: roundSalaryResultSnapshot(aggregates.report.snapshot, 2),
      wageGapDecompositionSnapshot: core.decomposition,
      neutralComparisonSnapshot: core.neutralComparison,
      payDispersionBasisSnapshot: core.payDispersionBasis,
    } satisfies ReportResultCreateAttributes

    await this.reportResultModel.create(resultValues)

    return this.getByReportId(reportId)
  }
}
