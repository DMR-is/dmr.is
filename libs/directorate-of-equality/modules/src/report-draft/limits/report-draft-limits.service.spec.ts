import { BadRequestException } from '@nestjs/common'
import { getModelToken } from '@nestjs/sequelize'
import { Test } from '@nestjs/testing'

import { MAX_OUTLIER_GROUPS } from '../../constants'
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
import {
  MAX_EMPLOYEES,
  MAX_PERSONAL_SUB_CRITERIA,
  MAX_ROLES,
  MAX_STEPS,
  MAX_SUB_CRITERIA_PER_CRITERION,
  MAX_TOTAL_SUB_CRITERIA,
} from '../../report-excel/workbook.schema'
import { MAX_DRAFT_CRITERIA } from './draft-limits'
import { ReportDraftLimitsService } from './report-draft-limits.service'
import { DraftSize } from './report-draft-limits.service.interface'

const report = { id: 'report-1' } as ReportModel

const { STRAIN, PERSONAL } = ReportCriterionTypeEnum

const size = (overrides: Partial<DraftSize> = {}): DraftSize => ({
  criteria: [],
  stepsBySubCriterion: new Map(),
  roles: 0,
  employees: 0,
  outlierGroups: 0,
  ...overrides,
})

const criterion = (id: string, subCriteria: number, type = STRAIN) => ({
  id,
  title: id,
  type,
  subCriteria: { length: subCriteria },
})

const criteria = (count: number, subCriteria = 0, type = STRAIN) =>
  Array.from({ length: count }, (_, i) => criterion(`c${i}`, subCriteria, type))

describe('ReportDraftLimitsService', () => {
  let service: ReportDraftLimitsService
  const criterionFindAll = jest.fn()
  const subFindAll = jest.fn()
  const stepFindAll = jest.fn()
  const roleCount = jest.fn()
  const employeeCount = jest.fn()
  const groupCount = jest.fn()

  beforeEach(async () => {
    const module = await Test.createTestingModule({
      providers: [
        ReportDraftLimitsService,
        {
          provide: getModelToken(ReportCriterionModel),
          useValue: { findAll: criterionFindAll },
        },
        {
          provide: getModelToken(ReportSubCriterionModel),
          useValue: { findAll: subFindAll },
        },
        {
          provide: getModelToken(ReportSubCriterionStepModel),
          useValue: { findAll: stepFindAll },
        },
        {
          provide: getModelToken(ReportEmployeeRoleModel),
          useValue: { count: roleCount },
        },
        {
          provide: getModelToken(ReportEmployeeModel),
          useValue: { count: employeeCount },
        },
        {
          provide: getModelToken(ReportOutlierGroupModel),
          useValue: { count: groupCount },
        },
      ],
    }).compile()

    service = module.get(ReportDraftLimitsService)
  })

  /** Makes the draft hold what `now` describes. */
  const given = (now: DraftSize) => {
    criterionFindAll.mockResolvedValue(now.criteria)
    subFindAll.mockResolvedValue(
      now.criteria.flatMap(({ id, subCriteria }) =>
        Array.from(subCriteria, (_, i) => ({
          id: `${id}-${i}`,
          reportCriterionId: id,
        })),
      ),
    )
    stepFindAll.mockResolvedValue(
      [...now.stepsBySubCriterion].flatMap(([id, count]) =>
        Array.from({ length: count }, () => ({ reportSubCriterionId: id })),
      ),
    )
    roleCount.mockResolvedValue(now.roles)
    employeeCount.mockResolvedValue(now.employees)
    groupCount.mockResolvedValue(now.outlierGroups)
  }

  const check = (now: DraftSize, before: DraftSize) => {
    given(now)
    return service.assertWithinLimits(report, before)
  }

  it('measures what the draft holds', async () => {
    const now = size({
      criteria: [criterion('c1', 2), criterion('c2', 0, PERSONAL)],
      stepsBySubCriterion: new Map([['c1-0', 3]]),
      roles: 4,
      employees: 5,
      outlierGroups: 6,
    })
    given(now)

    await expect(service.measure(report)).resolves.toEqual(now)
  })

  const steps = (count: number) =>
    size({ stepsBySubCriterion: new Map([['sub-1', count]]) })
  const subs = (...counts: number[]) =>
    size({ criteria: counts.map((n, i) => criterion(`c${i}`, n)) })

  it.each<[string, DraftSize, DraftSize]>([
    [
      'criteria',
      size({ criteria: criteria(MAX_DRAFT_CRITERIA) }),
      size({ criteria: criteria(MAX_DRAFT_CRITERIA + 1) }),
    ],
    ['roles', size({ roles: MAX_ROLES }), size({ roles: MAX_ROLES + 1 })],
    [
      'employees',
      size({ employees: MAX_EMPLOYEES }),
      size({ employees: MAX_EMPLOYEES + 1 }),
    ],
    [
      'outlier groups',
      size({ outlierGroups: MAX_OUTLIER_GROUPS }),
      size({ outlierGroups: MAX_OUTLIER_GROUPS + 1 }),
    ],
    ['steps on a sub-criterion', steps(MAX_STEPS), steps(MAX_STEPS + 1)],
    [
      'sub-criteria on a criterion',
      subs(MAX_SUB_CRITERIA_PER_CRITERION, MAX_SUB_CRITERIA_PER_CRITERION),
      subs(MAX_SUB_CRITERIA_PER_CRITERION, MAX_SUB_CRITERIA_PER_CRITERION + 1),
    ],
    [
      'sub-criteria in total',
      size({ criteria: criteria(10, MAX_TOTAL_SUB_CRITERIA / 10) }),
      size({
        criteria: [
          ...criteria(10, MAX_TOTAL_SUB_CRITERIA / 10),
          criterion('last', 1),
        ],
      }),
    ],
    [
      'personal sub-criteria',
      size({ criteria: criteria(5, MAX_PERSONAL_SUB_CRITERIA / 5, PERSONAL) }),
      size({
        criteria: [
          ...criteria(5, MAX_PERSONAL_SUB_CRITERIA / 5, PERSONAL),
          criterion('last', 1, PERSONAL),
        ],
      }),
    ],
  ])('allows a full set of %s and no more', async (_, full, over) => {
    await expect(check(full, size())).resolves.toBeUndefined()
    await expect(check(over, full)).rejects.toThrow(BadRequestException)
  })

  it.each<[string, DraftSize]>([
    ['criteria', size({ criteria: criteria(MAX_DRAFT_CRITERIA + 5) })],
    ['roles', size({ roles: MAX_ROLES + 5 })],
    ['employees', size({ employees: MAX_EMPLOYEES + 5 })],
    ['outlier groups', size({ outlierGroups: MAX_OUTLIER_GROUPS + 5 })],
    ['steps', steps(MAX_STEPS + 5)],
    ['sub-criteria', subs(MAX_SUB_CRITERIA_PER_CRITERION + 5)],
    [
      'sub-criteria in total',
      size({ criteria: criteria(11, MAX_TOTAL_SUB_CRITERIA / 10) }),
    ],
    [
      'personal sub-criteria',
      size({ criteria: criteria(6, MAX_PERSONAL_SUB_CRITERIA / 5, PERSONAL) }),
    ],
  ])('allows a batch that does not add to the %s', async (_, unchanged) => {
    await expect(check(unchanged, unchanged)).resolves.toBeUndefined()
  })

  it('judges each criterion by its own sub-criteria', async () => {
    const full = MAX_SUB_CRITERIA_PER_CRITERION

    await expect(
      check(subs(full + 5, 2), subs(full + 5, 1)),
    ).resolves.toBeUndefined()
  })
})
