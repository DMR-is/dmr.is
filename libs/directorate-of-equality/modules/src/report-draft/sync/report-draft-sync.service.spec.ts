import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common'
import { Test, TestingModule } from '@nestjs/testing'

import { LOGGER_PROVIDER } from '@dmr.is/logging'

import { ReportModel } from '../../report/models/report.model'
import { IReportDraftAssignmentService } from '../assignment/report-draft-assignment.service.interface'
import { AssignmentOwnerEnum } from '../assignment/report-draft-assignment.service.interface'
import { IReportDraftCriterionService } from '../criterion/report-draft-criterion.service.interface'
import { IReportDraftService } from '../draft/report-draft.service.interface'
import { IReportDraftEmployeeService } from '../employee/report-draft-employee.service.interface'
import { IReportDraftLimitsService } from '../limits/report-draft-limits.service.interface'
import { IReportDraftOutlierGroupService } from '../outlier-group/report-draft-outlier-group.service.interface'
import { IReportDraftRoleService } from '../role/report-draft-role.service.interface'
import { IReportDraftStepService } from '../step/report-draft-step.service.interface'
import { IReportDraftSubCriterionService } from '../sub-criterion/report-draft-sub-criterion.service.interface'
import { ReportDraftSyncService } from './report-draft-sync.service'
import { SyncMethodEnum } from './sync-method.enum'

const COMPANY = { nationalId: '1234567890' } as never
const REPORT = { id: 'report-1' } as ReportModel
const SIZE_BEFORE = { employees: 3 }

describe('ReportDraftSyncService', () => {
  let service: ReportDraftSyncService
  let reportDraft: { lockOwnedDraft: jest.Mock; touchDraft: jest.Mock }
  let criterion: Record<string, jest.Mock>
  let subCriterion: Record<string, jest.Mock>
  let step: Record<string, jest.Mock>
  let role: Record<string, jest.Mock>
  let employee: Record<string, jest.Mock>
  let assignment: Record<string, jest.Mock>
  let outlierGroup: Record<string, jest.Mock>
  let limits: { measure: jest.Mock; assertWithinLimits: jest.Mock }

  beforeEach(async () => {
    reportDraft = {
      lockOwnedDraft: jest.fn().mockResolvedValue(REPORT),
      touchDraft: jest.fn().mockResolvedValue(undefined),
    }
    criterion = {
      createCriterion: jest.fn(),
      updateCriterion: jest.fn(),
      removeCriterion: jest.fn(),
    }
    subCriterion = {
      createSubCriterion: jest.fn(),
      updateSubCriterion: jest.fn(),
      removeSubCriterion: jest.fn(),
    }
    step = {
      createSteps: jest.fn(),
      updateStep: jest.fn(),
      removeStep: jest.fn(),
      recomputeScores: jest.fn(),
    }
    role = {
      createRole: jest.fn(),
      updateRole: jest.fn(),
      removeRole: jest.fn(),
    }
    employee = {
      getMaxOrdinal: jest.fn().mockResolvedValue(0),
      createEmployees: jest.fn(),
      updateEmployee: jest.fn(),
      removeEmployee: jest.fn(),
    }
    assignment = {
      setRoleSteps: jest.fn(),
      setEmployeeSteps: jest.fn(),
      snapshotAssignmentsForSteps: jest.fn().mockResolvedValue([]),
      clampOrphanedAssignments: jest.fn(),
    }
    outlierGroup = {
      createGroup: jest.fn(),
      updateGroup: jest.fn(),
      removeGroup: jest.fn(),
      setEmployeeGroup: jest.fn(),
      clearEmployeeGroup: jest.fn(),
    }

    limits = {
      measure: jest.fn().mockResolvedValue(SIZE_BEFORE),
      assertWithinLimits: jest.fn().mockResolvedValue(undefined),
    }

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ReportDraftSyncService,
        { provide: LOGGER_PROVIDER, useValue: { info: jest.fn() } },
        { provide: IReportDraftService, useValue: reportDraft },
        { provide: IReportDraftCriterionService, useValue: criterion },
        { provide: IReportDraftSubCriterionService, useValue: subCriterion },
        { provide: IReportDraftStepService, useValue: step },
        { provide: IReportDraftRoleService, useValue: role },
        { provide: IReportDraftEmployeeService, useValue: employee },
        { provide: IReportDraftAssignmentService, useValue: assignment },
        { provide: IReportDraftOutlierGroupService, useValue: outlierGroup },
        { provide: IReportDraftLimitsService, useValue: limits },
      ],
    }).compile()

    service = module.get(ReportDraftSyncService)
  })

  it('locks the draft once', async () => {
    await service.syncDraft('prov-1', COMPANY, {})
    expect(reportDraft.lockOwnedDraft).toHaveBeenCalledTimes(1)
    expect(reportDraft.lockOwnedDraft).toHaveBeenCalledWith('prov-1', COMPANY)
  })

  it('applies creates/updates through the appliers with the resolved report', async () => {
    await service.syncDraft('prov-1', COMPANY, {
      criteria: [
        { method: SyncMethodEnum.CREATE, id: 'c1', data: { title: 'A' } },
      ],
      roles: [
        { method: SyncMethodEnum.CREATE, id: 'r1', data: { title: 'R' } },
      ],
    })
    expect(criterion.createCriterion).toHaveBeenCalledWith(REPORT, 'c1', {
      title: 'A',
    })
    expect(role.createRole).toHaveBeenCalledWith(REPORT, 'r1', { title: 'R' })
  })

  it('creates the employees of a batch in one call, from the current max ordinal', async () => {
    employee.getMaxOrdinal.mockResolvedValue(5)
    await service.syncDraft('prov-1', COMPANY, {
      employees: [
        { method: SyncMethodEnum.CREATE, id: 'e1', data: {} },
        { method: SyncMethodEnum.CREATE, id: 'e2', data: {} },
      ],
    })
    expect(employee.createEmployees).toHaveBeenCalledTimes(1)
    expect(employee.createEmployees).toHaveBeenCalledWith(
      REPORT,
      [
        { id: 'e1', data: {} },
        { id: 'e2', data: {} },
      ],
      5,
    )
  })

  it('measures the draft before the batch and checks it after the removals', async () => {
    await service.syncDraft('prov-1', COMPANY, {
      roles: [
        { method: SyncMethodEnum.CREATE, id: 'r1', data: { title: 'R' } },
        { method: SyncMethodEnum.REMOVE, id: 'r2' },
      ],
    })

    expect(limits.assertWithinLimits).toHaveBeenCalledWith(REPORT, SIZE_BEFORE)
    const [measured, created, removed, checked] = [
      limits.measure,
      role.createRole,
      role.removeRole,
      limits.assertWithinLimits,
    ].map((mock) => mock.mock.invocationCallOrder[0])
    expect(measured).toBeLessThan(created)
    expect(removed).toBeLessThan(checked)
  })

  it('clears the personal steps of an employee sent with a null set', async () => {
    await service.syncDraft('prov-1', COMPANY, {
      employees: [
        {
          method: SyncMethodEnum.UPDATE,
          id: 'E1',
          data: { stepIds: null as never },
        },
      ],
    })

    expect(assignment.setEmployeeSteps).toHaveBeenCalledWith(
      REPORT,
      new Map([['e1', []]]),
    )
  })

  it('applies folded step assignments after the entity rows', async () => {
    await service.syncDraft('prov-1', COMPANY, {
      roles: [
        {
          method: SyncMethodEnum.CREATE,
          id: 'r1',
          data: { title: 'R', stepIds: ['s1'] },
        },
      ],
      employees: [
        {
          method: SyncMethodEnum.UPDATE,
          id: 'e1',
          data: { stepIds: ['s1', 's2'] },
        },
      ],
    })
    expect(assignment.setRoleSteps).toHaveBeenCalledWith(REPORT, 'r1', ['s1'])
    expect(assignment.setEmployeeSteps).toHaveBeenCalledWith(
      REPORT,
      new Map([['e1', ['s1', 's2']]]),
    )
  })

  it('routes a null membership to the clear applier and a group id to the set applier', async () => {
    await service.syncDraft('prov-1', COMPANY, {
      employees: [
        {
          method: SyncMethodEnum.UPDATE,
          id: 'e1',
          data: { outlierGroupId: null },
        },
        {
          method: SyncMethodEnum.UPDATE,
          id: 'e2',
          data: { outlierGroupId: 'g1' },
        },
      ],
    })

    expect(outlierGroup.clearEmployeeGroup).toHaveBeenCalledTimes(1)
    expect(outlierGroup.clearEmployeeGroup).toHaveBeenCalledWith(REPORT, 'e1')
    // A null clear must never reach setEmployeeGroup — it would look up a
    // group with a null id and 404 the most ordinary grouping edit there is.
    expect(outlierGroup.setEmployeeGroup).toHaveBeenCalledTimes(1)
    expect(outlierGroup.setEmployeeGroup).toHaveBeenCalledWith(
      REPORT,
      'e2',
      'g1',
    )
  })

  it('leaves an employee without an outlierGroupId key alone', async () => {
    await service.syncDraft('prov-1', COMPANY, {
      employees: [
        {
          method: SyncMethodEnum.UPDATE,
          id: 'e1',
          data: { baseSalary: 900000 },
        },
      ],
    })

    expect(outlierGroup.setEmployeeGroup).not.toHaveBeenCalled()
    expect(outlierGroup.clearEmployeeGroup).not.toHaveBeenCalled()
  })

  // Membership is recorded as the client sent it. Detection is a property of
  // the whole draft and this endpoint is chunked, so mid-batch it would only
  // describe a half-applied population — submit reconciles instead.
  it('records membership without consulting outlier detection', async () => {
    await service.syncDraft('prov-1', COMPANY, {
      employees: [
        {
          method: SyncMethodEnum.UPDATE,
          id: 'e1',
          data: { outlierGroupId: 'g1' },
        },
      ],
    })

    expect(outlierGroup.setEmployeeGroup).toHaveBeenCalledWith(
      REPORT,
      'e1',
      'g1',
    )
  })

  it('propagates a 404 from a membership set', async () => {
    outlierGroup.setEmployeeGroup.mockRejectedValue(
      new NotFoundException('Employee "ghost" not found'),
    )

    await expect(
      service.syncDraft('prov-1', COMPANY, {
        employees: [
          {
            method: SyncMethodEnum.UPDATE,
            id: 'ghost',
            data: { outlierGroupId: 'g1' },
          },
        ],
      }),
    ).rejects.toThrow(NotFoundException)
    expect(reportDraft.touchDraft).not.toHaveBeenCalled()
  })

  // removeGroup refuses to orphan members, so a group only reads as empty
  // after the batch's own sets have moved its members out.
  it("removes outlier groups after the batch's own membership sets", async () => {
    const order: string[] = []
    outlierGroup.setEmployeeGroup.mockImplementation(() => {
      order.push('set')
    })
    outlierGroup.removeGroup.mockImplementation(() => {
      order.push('remove')
    })

    await service.syncDraft('prov-1', COMPANY, {
      employees: [
        {
          method: SyncMethodEnum.UPDATE,
          id: 'e1',
          data: { outlierGroupId: 'g2' },
        },
      ],
      outlierGroups: [{ method: SyncMethodEnum.REMOVE, id: 'g1' }],
    })

    expect(order).toEqual(['set', 'remove'])
  })

  // The invariant that ordering exists to serve: a group with members left in
  // it still aborts the whole batch.
  it('aborts the batch when a group still has members', async () => {
    outlierGroup.removeGroup.mockRejectedValue(
      new ConflictException('still has 1 member(s)'),
    )

    await expect(
      service.syncDraft('prov-1', COMPANY, {
        outlierGroups: [{ method: SyncMethodEnum.REMOVE, id: 'g1' }],
      }),
    ).rejects.toThrow(ConflictException)
    expect(reportDraft.touchDraft).not.toHaveBeenCalled()
  })

  // Sync only ever writes children, so without this the abandoned-draft reaper
  // would hard-delete a draft that is being actively edited.
  it('touches the report row so child-only edits count as activity', async () => {
    await service.syncDraft('prov-1', COMPANY, {
      employees: [{ method: SyncMethodEnum.CREATE, id: 'e1', data: {} }],
    })
    expect(reportDraft.touchDraft).toHaveBeenCalledWith('report-1')
  })

  it('does not touch the report row when the batch is rejected', async () => {
    await expect(
      service.syncDraft('prov-1', COMPANY, {
        employees: [{ method: SyncMethodEnum.CREATE, data: {} }],
      }),
    ).rejects.toThrow(BadRequestException)
    expect(reportDraft.touchDraft).not.toHaveBeenCalled()
  })

  it('routes removals to the remove appliers', async () => {
    await service.syncDraft('prov-1', COMPANY, {
      employees: [{ method: SyncMethodEnum.REMOVE, id: 'e1' }],
      criteria: [{ method: SyncMethodEnum.REMOVE, id: 'c1' }],
    })
    expect(employee.removeEmployee).toHaveBeenCalledWith(REPORT, 'e1')
    expect(criterion.removeCriterion).toHaveBeenCalledWith(REPORT, 'c1')
  })

  it('rejects a CREATE without id or data', async () => {
    await expect(
      service.syncDraft('prov-1', COMPANY, {
        roles: [{ method: SyncMethodEnum.CREATE, id: 'r1' }],
      }),
    ).rejects.toBeInstanceOf(BadRequestException)
    await expect(
      service.syncDraft('prov-1', COMPANY, {
        roles: [{ method: SyncMethodEnum.CREATE, data: { title: 'R' } }],
      }),
    ).rejects.toBeInstanceOf(BadRequestException)
  })

  it('rejects a REMOVE without id', async () => {
    await expect(
      service.syncDraft('prov-1', COMPANY, {
        roles: [{ method: SyncMethodEnum.REMOVE }],
      }),
    ).rejects.toBeInstanceOf(BadRequestException)
  })

  describe('step scores', () => {
    it('re-derives them once the tree changes are applied', async () => {
      const order: string[] = []
      subCriterion.updateSubCriterion.mockImplementation(async () =>
        order.push('updateSubCriterion'),
      )
      step.removeStep.mockImplementation(async () => order.push('removeStep'))
      step.recomputeScores.mockImplementation(async () =>
        order.push('recomputeScores'),
      )

      await service.syncDraft('prov-1', COMPANY, {
        subCriteria: [
          { method: SyncMethodEnum.UPDATE, id: 's1', data: { weight: 10 } },
        ],
        steps: [{ method: SyncMethodEnum.REMOVE, id: 'step-5' }],
      })

      expect(order).toEqual([
        'updateSubCriterion',
        'removeStep',
        'recomputeScores',
      ])
      expect(step.recomputeScores).toHaveBeenCalledWith(
        REPORT,
        new Map([['s1', 10]]),
      )
    })

    it('leaves them alone when the batch does not touch the tree', async () => {
      await service.syncDraft('prov-1', COMPANY, {
        employees: [{ method: SyncMethodEnum.CREATE, id: 'e1', data: {} }],
      })

      expect(step.recomputeScores).not.toHaveBeenCalled()
    })
  })

  describe('step-removal clamping', () => {
    const roleSnapshot = {
      owner: AssignmentOwnerEnum.ROLE,
      ownerId: 'r1',
      subCriterionId: 'sub-1',
      order: 5,
    }

    it('snapshots before any applier runs and clamps after every removal', async () => {
      const order: string[] = []
      assignment.snapshotAssignmentsForSteps.mockImplementation(async () => {
        order.push('snapshot')
        return [roleSnapshot]
      })
      step.updateStep.mockImplementation(async () => order.push('updateStep'))
      step.removeStep.mockImplementation(async () => order.push('removeStep'))
      assignment.clampOrphanedAssignments.mockImplementation(async () =>
        order.push('clamp'),
      )

      await service.syncDraft('prov-1', COMPANY, {
        steps: [
          {
            method: SyncMethodEnum.UPDATE,
            id: 'step-4',
            data: { order: 4 },
          },
          { method: SyncMethodEnum.REMOVE, id: 'step-5' },
        ],
      })

      // The snapshot has to precede every write: removeStep destroys the join
      // rows, and a folded stepIds would clear them even earlier.
      expect(order).toEqual(['snapshot', 'updateStep', 'removeStep', 'clamp'])
      expect(assignment.snapshotAssignmentsForSteps).toHaveBeenCalledWith(
        REPORT,
        ['step-5'],
      )
      expect(assignment.clampOrphanedAssignments).toHaveBeenCalledWith(REPORT, [
        roleSnapshot,
      ])
    })

    it('does not snapshot when the batch removes no steps', async () => {
      await service.syncDraft('prov-1', COMPANY, {
        steps: [
          {
            method: SyncMethodEnum.UPDATE,
            id: 'step-1',
            data: { order: 1 },
          },
        ],
      })

      expect(assignment.snapshotAssignmentsForSteps).not.toHaveBeenCalled()
      expect(assignment.clampOrphanedAssignments).toHaveBeenCalledWith(
        REPORT,
        [],
      )
    })

    it('drops the snapshot for an owner whose stepIds the same batch states', async () => {
      assignment.snapshotAssignmentsForSteps.mockResolvedValue([
        roleSnapshot,
        {
          owner: AssignmentOwnerEnum.EMPLOYEE,
          ownerId: 'e1',
          subCriterionId: 'sub-2',
          order: 3,
        },
        {
          owner: AssignmentOwnerEnum.EMPLOYEE,
          ownerId: 'e2',
          subCriterionId: 'sub-2',
          order: 3,
        },
      ])

      await service.syncDraft('prov-1', COMPANY, {
        steps: [{ method: SyncMethodEnum.REMOVE, id: 'step-5' }],
        // r1 restates its classifications outright — the explicit value wins.
        roles: [
          {
            method: SyncMethodEnum.UPDATE,
            id: 'r1',
            data: { stepIds: ['step-4'] },
          },
        ],
        employees: [
          {
            method: SyncMethodEnum.UPDATE,
            id: 'e1',
            data: { stepIds: [] },
          },
          // A command without a stepIds key says nothing about the
          // classifications, so e2 still clamps.
          {
            method: SyncMethodEnum.UPDATE,
            id: 'e2',
            data: { reportEmployeeRoleId: 'r1' },
          },
        ],
      })

      expect(assignment.clampOrphanedAssignments).toHaveBeenCalledWith(REPORT, [
        {
          owner: AssignmentOwnerEnum.EMPLOYEE,
          ownerId: 'e2',
          subCriterionId: 'sub-2',
          order: 3,
        },
      ])
    })

    it('clamps only after the report is otherwise consistent, before touchDraft', async () => {
      const order: string[] = []
      assignment.snapshotAssignmentsForSteps.mockResolvedValue([roleSnapshot])
      assignment.clampOrphanedAssignments.mockImplementation(async () =>
        order.push('clamp'),
      )
      reportDraft.touchDraft.mockImplementation(async () => order.push('touch'))

      await service.syncDraft('prov-1', COMPANY, {
        steps: [{ method: SyncMethodEnum.REMOVE, id: 'step-5' }],
      })

      expect(order).toEqual(['clamp', 'touch'])
    })
  })
})
