import { BadRequestException, Inject, Injectable } from '@nestjs/common'

import { Logger, LOGGER_PROVIDER } from '@dmr.is/logging'

import { CompanyDto } from '../../company/dto/company.dto'
import {
  AssignmentOwnerEnum,
  IReportDraftAssignmentService,
} from '../assignment/report-draft-assignment.service.interface'
import { IReportDraftCriterionService } from '../criterion/report-draft-criterion.service.interface'
import { IReportDraftService } from '../draft/report-draft.service.interface'
import { IReportDraftEmployeeService } from '../employee/report-draft-employee.service.interface'
import { IReportDraftLimitsService } from '../limits/report-draft-limits.service.interface'
import { IReportDraftOutlierGroupService } from '../outlier-group/report-draft-outlier-group.service.interface'
import { IReportDraftRoleService } from '../role/report-draft-role.service.interface'
import { IReportDraftStepService } from '../step/report-draft-step.service.interface'
import { IReportDraftSubCriterionService } from '../sub-criterion/report-draft-sub-criterion.service.interface'
import { EmployeeChangeDataDto } from './dto/change-employee.dto'
import { RoleChangeDataDto } from './dto/change-role.dto'
import { SyncDraftDto } from './dto/sync-draft.dto'
import { IReportDraftSyncService } from './report-draft-sync.service.interface'
import { SyncMethodEnum } from './sync-method.enum'

const LOGGING_CONTEXT = 'ReportDraftSyncService'

/** A single tagged command, structurally shared by every collection's DTO. */
interface Command<D> {
  method: SyncMethodEnum
  id?: string
  data?: D
}

interface Partitioned<D> {
  creates: { id: string; data: D }[]
  updates: { id: string; data: D }[]
  removes: string[]
}

@Injectable()
export class ReportDraftSyncService implements IReportDraftSyncService {
  constructor(
    @Inject(LOGGER_PROVIDER) private readonly logger: Logger,
    @Inject(IReportDraftService)
    private readonly reportDraftService: IReportDraftService,
    @Inject(IReportDraftCriterionService)
    private readonly criterionService: IReportDraftCriterionService,
    @Inject(IReportDraftSubCriterionService)
    private readonly subCriterionService: IReportDraftSubCriterionService,
    @Inject(IReportDraftStepService)
    private readonly stepService: IReportDraftStepService,
    @Inject(IReportDraftRoleService)
    private readonly roleService: IReportDraftRoleService,
    @Inject(IReportDraftEmployeeService)
    private readonly employeeService: IReportDraftEmployeeService,
    @Inject(IReportDraftAssignmentService)
    private readonly assignmentService: IReportDraftAssignmentService,
    @Inject(IReportDraftOutlierGroupService)
    private readonly outlierGroupService: IReportDraftOutlierGroupService,
    @Inject(IReportDraftLimitsService)
    private readonly limitsService: IReportDraftLimitsService,
  ) {}

  /**
   * Applies the batch in dependency order under the request transaction:
   *   0. snapshot the assignments the batch's step removals will destroy
   *   1. create/update the criteria tree (criteria → sub → steps)
   *   2. create/update roles and employees (rows only)
   *   3. apply folded step assignments (role + employee `stepIds`)
   *   4. create/update outlier groups
   *   5. clear folded outlier-group membership (`outlierGroupId: null`)
   *   6. removals, dependents first (employees → steps → sub → criteria → roles)
   *      and re-derive the step scores from the tree that is left
   *   7. apply outlier-group membership, then remove groups
   *   8. re-home the assignments orphaned by step removals (step 0's snapshot)
   *   9. check that the batch has not taken the draft over its limits
   *  10. touch the report row so the prune cron sees child-only edits
   * Any failure throws and the CLS transaction rolls the whole batch back.
   * Referential integrity is enforced inline by the appliers (role/group remove
   * refuse to orphan; membership must name an employee and a group of this
   * draft) plus DB FKs.
   *
   * Steps 0 and 8 exist because a step assignment is addressed by step id, not
   * by (sub-criterion, order): removing a step used to drop every assignment
   * standing on it without a word, and the portal — which reads id → order —
   * then had nothing to fall back on but the first step, silently marking a
   * top-scoring role as 1. þrep. See `clampOrphanedAssignments` for the
   * prefer-lower rule and why it, rather than any non-empty answer, is the
   * correct one.
   *
   * Sync deliberately does NOT judge membership against the detected-outlier
   * set. Detection is derived from the whole draft and this endpoint is chunked
   * (`MAX_SYNC_COMMANDS`), so mid-batch any answer it gave would be about a
   * half-applied population — see `ReportDraftSubmitService.pruneStaleMemberships`,
   * which reconciles at submit, the one point where the draft is complete.
   */
  async syncDraft(
    providerId: string,
    company: CompanyDto,
    input: SyncDraftDto,
  ): Promise<void> {
    // One batch at a time per draft, so the limits and the ordinals count rows
    // that no other batch is changing.
    const report = await this.reportDraftService.lockOwnedDraft(
      providerId,
      company,
    )

    const criteria = this.partition(input.criteria ?? [], 'Criterion')
    const subCriteria = this.partition(input.subCriteria ?? [], 'Sub-criterion')
    const steps = this.partition(input.steps ?? [], 'Step')
    const roles = this.partition(input.roles ?? [], 'Role')
    const employees = this.partition(input.employees ?? [], 'Employee')
    const groups = this.partition(input.outlierGroups ?? [], 'Outlier group')

    const sizeBefore = await this.limitsService.measure(report)

    // 0. Snapshot what the step removals are about to destroy. This has to run
    //    before any write: `removeStep` destroys the join rows outright, and a
    //    folded `stepIds` in step 3 would clear them even earlier.
    //
    //    An owner whose `stepIds` this same batch sets explicitly is left out —
    //    that value is the applicant's own answer (it is how the Flokkun starfa
    //    screen saves) and must not be second-guessed by a clamp.
    const explicitOwnerIds = this.ownersWithExplicitSteps(roles, employees)
    const orphaned =
      steps.removes.length === 0
        ? []
        : (
            await this.assignmentService.snapshotAssignmentsForSteps(
              report,
              steps.removes,
            )
          ).filter(
            (snapshot) =>
              !explicitOwnerIds[snapshot.owner].has(snapshot.ownerId),
          )

    // 1. Criteria tree — parents before children.
    for (const c of criteria.creates) {
      await this.criterionService.createCriterion(report, c.id, c.data)
    }
    for (const c of criteria.updates) {
      await this.criterionService.updateCriterion(report, c.id, c.data)
    }
    for (const c of subCriteria.creates) {
      await this.subCriterionService.createSubCriterion(report, c.id, c.data)
    }
    for (const c of subCriteria.updates) {
      await this.subCriterionService.updateSubCriterion(report, c.id, c.data)
    }
    if (steps.creates.length > 0) {
      await this.stepService.createSteps(report, steps.creates)
    }
    for (const c of steps.updates) {
      await this.stepService.updateStep(report, c.id, c.data)
    }

    // 2. Roles, then employees (rows only). Employee ordinals are handed out
    //    from the current max so bulk creates don't each query max().
    for (const c of roles.creates) {
      await this.roleService.createRole(report, c.id, c.data)
    }
    for (const c of roles.updates) {
      await this.roleService.updateRole(report, c.id, c.data)
    }
    if (employees.creates.length > 0) {
      await this.employeeService.createEmployees(
        report,
        employees.creates,
        await this.employeeService.getMaxOrdinal(report),
      )
    }
    for (const c of employees.updates) {
      await this.employeeService.updateEmployee(report, c.id, c.data)
    }

    // 3. Folded step assignments (steps + owners now exist).
    for (const c of [...roles.creates, ...roles.updates]) {
      if (c.data.stepIds !== undefined) {
        await this.assignmentService.setRoleSteps(report, c.id, c.data.stepIds)
      }
    }
    const employeeSteps = new Map<string, string[]>()
    for (const c of [...employees.creates, ...employees.updates]) {
      if (c.data.stepIds !== undefined) {
        employeeSteps.set(c.id, c.data.stepIds ?? [])
      }
    }
    if (employeeSteps.size > 0) {
      await this.assignmentService.setEmployeeSteps(report, employeeSteps)
    }

    // 4. Outlier groups.
    for (const c of groups.creates) {
      await this.outlierGroupService.createGroup(report, c.id, c.data)
    }
    for (const c of groups.updates) {
      await this.outlierGroupService.updateGroup(report, c.id, c.data)
    }

    // 5. Membership clears — before group removals so an emptied group can be
    //    removed in the same batch.
    const membership = [...employees.creates, ...employees.updates].filter(
      (c) => c.data.outlierGroupId !== undefined,
    )
    for (const c of membership) {
      if (c.data.outlierGroupId === null) {
        await this.outlierGroupService.clearEmployeeGroup(report, c.id)
      }
    }

    // 6. Removals — dependents first. Outlier groups are held back to step 7,
    //    after the batch's own membership sets have had their say about who is
    //    still in them.
    for (const id of employees.removes) {
      await this.employeeService.removeEmployee(report, id)
    }
    for (const id of steps.removes) {
      await this.stepService.removeStep(report, id)
    }
    for (const id of subCriteria.removes) {
      await this.subCriterionService.removeSubCriterion(report, id)
    }
    for (const id of criteria.removes) {
      await this.criterionService.removeCriterion(report, id)
    }
    for (const id of roles.removes) {
      await this.roleService.removeRole(report, id)
    }

    // Weights, orders and scale lengths all decide a score, so this waits until
    // the tree is final. Employee-only chunks leave it alone.
    if (input.subCriteria?.length || input.steps?.length) {
      const submittedWeights = new Map<string, number>()
      for (const c of [...subCriteria.creates, ...subCriteria.updates]) {
        if (c.data.weight !== undefined) {
          submittedWeights.set(c.id, c.data.weight)
        }
      }
      await this.stepService.recomputeScores(report, submittedWeights)
    }

    // 7. Membership sets, then group removals — `removeGroup` refuses to orphan
    //    members, so a group only reads as empty once the batch's own sets have
    //    moved everyone out of it.
    for (const c of membership) {
      if (typeof c.data.outlierGroupId === 'string') {
        await this.outlierGroupService.setEmployeeGroup(
          report,
          c.id,
          c.data.outlierGroupId,
        )
      }
    }
    for (const id of groups.removes) {
      await this.outlierGroupService.removeGroup(report, id)
    }

    // 8. Re-home the assignments orphaned by the step removals in step 6, to
    //    the nearest surviving step of the same sub-criterion — named by the id
    //    step 0 captured, so a step UPDATE in step 1 that renumbered a survivor
    //    cannot make the resolution span two scales. Only a wholesale template
    //    swap (every step removed, a fresh set created) leaves no pre-batch
    //    sibling to name, and falls back to the POST-batch orders.
    await this.assignmentService.clampOrphanedAssignments(report, orphaned)

    // 9. Counted last, so a batch that replaces rows is judged by its result.
    await this.limitsService.assertWithinLimits(report, sizeBefore)

    // 10. Everything above writes children only. Touch the report row so the
    // abandoned-draft reaper sees an actively-edited draft as active.
    await this.reportDraftService.touchDraft(report.id)

    this.logger.info(`Synced draft "${report.id}"`, {
      context: LOGGING_CONTEXT,
      reportId: report.id,
    })
  }

  /**
   * The owners whose assignments this batch states outright, in which case the
   * explicit value wins and the snapshot is discarded. Only a `stepIds` key
   * counts — a command that merely renames a role says nothing about its
   * classifications.
   */
  private ownersWithExplicitSteps(
    roles: Partitioned<RoleChangeDataDto>,
    employees: Partitioned<EmployeeChangeDataDto>,
  ): Record<AssignmentOwnerEnum, Set<string>> {
    const idsWithSteps = (
      commands: Partitioned<{ stepIds?: string[] }>,
    ): Set<string> =>
      new Set(
        [...commands.creates, ...commands.updates]
          .filter((c) => c.data.stepIds !== undefined)
          .map((c) => c.id),
      )

    return {
      [AssignmentOwnerEnum.ROLE]: idsWithSteps(roles),
      [AssignmentOwnerEnum.EMPLOYEE]: idsWithSteps(employees),
    }
  }

  /**
   * Splits a collection's commands into creates/updates/removes, validating the
   * `method` ↔ `id`/`data` contract: CREATE/UPDATE need both id and data, REMOVE
   * needs an id. Client-minted ids make CREATE an idempotent upsert downstream.
   */
  private partition<D>(commands: Command<D>[], label: string): Partitioned<D> {
    const result: Partitioned<D> = { creates: [], updates: [], removes: [] }
    for (const command of commands) {
      // As Postgres returns it, so ids can be compared in memory.
      const id = command.id?.toLowerCase()
      switch (command.method) {
        case SyncMethodEnum.CREATE:
          if (!id || command.data === undefined) {
            throw new BadRequestException(
              `${label} CREATE requires "id" and "data"`,
            )
          }
          result.creates.push({ id, data: command.data })
          break
        case SyncMethodEnum.UPDATE:
          if (!id || command.data === undefined) {
            throw new BadRequestException(
              `${label} UPDATE requires "id" and "data"`,
            )
          }
          result.updates.push({ id, data: command.data })
          break
        case SyncMethodEnum.REMOVE:
          if (!id) {
            throw new BadRequestException(`${label} REMOVE requires "id"`)
          }
          result.removes.push(id)
          break
        default:
          throw new BadRequestException(
            `${label} command has an unknown method`,
          )
      }
    }
    return result
  }
}
