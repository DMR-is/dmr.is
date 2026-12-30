import { BadRequestException, NotFoundException } from '@nestjs/common'
import { getModelToken } from '@nestjs/sequelize'
import { Test } from '@nestjs/testing'

import { LOGGER_PROVIDER } from '@dmr.is/logging'

import { CompanyDto } from '../../company/dto/company.dto'
import {
  CompanyReportStatusEnum,
  CompanySizeEnum,
  CompanyStatusEnum,
} from '../../company/models/company.enums'
import { ReportModel } from '../../report/models/report.model'
import { ReportCriterionModel } from '../../report-criterion/models/report-criterion.model'
import { ReportSubCriterionModel } from '../../report-criterion/models/report-sub-criterion.model'
import { ReportSubCriterionStepModel } from '../../report-criterion/models/report-sub-criterion-step.model'
import { ReportEmployeePersonalCriterionStepModel } from '../../report-employee/models/report-employee-personal-criterion-step.model'
import { ReportEmployeeRoleCriterionStepModel } from '../../report-employee/models/report-employee-role-criterion-step.model'
import { IReportDraftService } from '../draft/report-draft.service.interface'
import { StepChangeDataDto } from '../sync/dto/change-step.dto'
import { ReportDraftStepService } from './report-draft-step.service'

const REPORT_ID = 'report-id-1'
const CRITERION_ID = 'criterion-id-1'
const SUB_ID = 'sub-id-1'
const STEP_ID = 'step-id-1'
const PROVIDER_ID = 'island-is-application-uuid-draft'

const report = { id: REPORT_ID } as ReportModel

const COMPANY = {
  id: 'company-1',
  nationalId: '5500000000',
  employeeCountCategory: CompanySizeEnum.LARGE,
  status: CompanyStatusEnum.ACTIVE,
  reportStatus: CompanyReportStatusEnum.SATISFACTORY,
} as unknown as CompanyDto

const mockLogger = {
  debug: jest.fn(),
  info: jest.fn(),
  warn: jest.fn(),
  error: jest.fn(),
}

describe('ReportDraftStepService', () => {
  let service: ReportDraftStepService
  let findOwnedDraft: jest.Mock
  let criterionFindAll: jest.Mock
  let subFindAll: jest.Mock
  let stepFindAll: jest.Mock
  let stepFindByPk: jest.Mock
  let stepBulkCreate: jest.Mock
  let stepUpdate: jest.Mock
  let roleStepDestroy: jest.Mock
  let personalStepDestroy: jest.Mock

  beforeEach(async () => {
    findOwnedDraft = jest.fn().mockResolvedValue({ id: REPORT_ID })
    criterionFindAll = jest.fn().mockResolvedValue([{ id: CRITERION_ID }])
    subFindAll = jest
      .fn()
      .mockResolvedValue([{ id: SUB_ID, reportCriterionId: CRITERION_ID }])
    stepFindAll = jest.fn().mockResolvedValue([])
    stepFindByPk = jest.fn().mockResolvedValue(null)
    stepBulkCreate = jest.fn()
    stepUpdate = jest.fn()
    roleStepDestroy = jest.fn()
    personalStepDestroy = jest.fn()

    const module = await Test.createTestingModule({
      providers: [
        ReportDraftStepService,
        { provide: LOGGER_PROVIDER, useValue: mockLogger },
        { provide: IReportDraftService, useValue: { findOwnedDraft } },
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
          useValue: {
            findAll: stepFindAll,
            findByPk: stepFindByPk,
            bulkCreate: stepBulkCreate,
            update: stepUpdate,
          },
        },
        {
          provide: getModelToken(ReportEmployeeRoleCriterionStepModel),
          useValue: { destroy: roleStepDestroy },
        },
        {
          provide: getModelToken(ReportEmployeePersonalCriterionStepModel),
          useValue: { destroy: personalStepDestroy },
        },
      ],
    }).compile()

    service = module.get(ReportDraftStepService)
  })

  describe('listSteps', () => {
    it('400s when the sub-criterion does not exist', async () => {
      subFindAll.mockResolvedValueOnce([])

      await expect(
        service.listSteps(PROVIDER_ID, COMPANY, SUB_ID),
      ).rejects.toThrow(BadRequestException)
    })

    it('400s when the sub-criterion belongs to another draft', async () => {
      criterionFindAll.mockResolvedValueOnce([])

      await expect(
        service.listSteps(PROVIDER_ID, COMPANY, SUB_ID),
      ).rejects.toThrow(BadRequestException)
    })
  })

  describe('createSteps', () => {
    const create = (id: string, data: Partial<StepChangeDataDto> = {}) => ({
      id,
      data: {
        subCriterionId: SUB_ID,
        order: 1,
        description: 'd',
        ...data,
      },
    })

    it('inserts the new steps together, with the client-minted ids', async () => {
      await service.createSteps(report, [
        create(STEP_ID),
        create('step-2', { order: 2 }),
      ])

      expect(stepBulkCreate).toHaveBeenCalledTimes(1)
      expect(stepBulkCreate).toHaveBeenCalledWith([
        {
          id: STEP_ID,
          reportSubCriterionId: SUB_ID,
          order: 1,
          description: 'd',
          score: 0,
        },
        expect.objectContaining({ id: 'step-2', order: 2 }),
      ])
    })

    it('updates in place when the id already exists', async () => {
      const update = jest.fn()
      stepFindAll.mockResolvedValueOnce([
        { id: STEP_ID, reportSubCriterionId: SUB_ID, update },
      ])

      await service.createSteps(report, [
        create(STEP_ID, { order: 2, description: 'd2' }),
      ])

      expect(update).toHaveBeenCalledWith({
        order: 2,
        description: 'd2',
      })
      expect(stepBulkCreate).not.toHaveBeenCalled()
    })

    it('400s when the id belongs to a different sub-criterion', async () => {
      stepFindAll.mockResolvedValueOnce([
        { id: STEP_ID, reportSubCriterionId: 'other-sub', update: jest.fn() },
      ])

      await expect(
        service.createSteps(report, [create(STEP_ID)]),
      ).rejects.toThrow(BadRequestException)
    })

    it.each([undefined, null])('400s when a field is %s', async (order) => {
      await expect(
        service.createSteps(report, [
          create(STEP_ID, { order: order as undefined }),
        ]),
      ).rejects.toThrow(BadRequestException)
      expect(stepBulkCreate).not.toHaveBeenCalled()
    })

    it('400s when the parent sub-criterion is not in the draft', async () => {
      subFindAll.mockResolvedValueOnce([])

      await expect(
        service.createSteps(report, [create(STEP_ID)]),
      ).rejects.toThrow(BadRequestException)
      expect(stepBulkCreate).not.toHaveBeenCalled()
    })
  })

  describe('updateStep', () => {
    it('patches the step', async () => {
      const update = jest.fn()
      stepFindByPk.mockResolvedValueOnce({
        id: STEP_ID,
        reportSubCriterionId: SUB_ID,
        update,
      })

      await service.updateStep(report, STEP_ID, { description: 'new' })

      expect(update).toHaveBeenCalledWith({ description: 'new' })
    })

    it('404s updating a step not in the draft', async () => {
      stepFindByPk.mockResolvedValueOnce(null)

      await expect(
        service.updateStep(report, STEP_ID, { description: 'new' }),
      ).rejects.toThrow(NotFoundException)
    })
  })

  describe('recomputeScores', () => {
    const stepRow = (id: string, order: number, subId = SUB_ID) => ({
      id,
      reportSubCriterionId: subId,
      order,
    })

    it('scores each step from its place on the scale and the weight', async () => {
      subFindAll.mockResolvedValueOnce([{ id: SUB_ID, weight: 20 }])
      const rows = [stepRow('b', 2), stepRow('a', 1)]
      stepFindAll.mockResolvedValueOnce(rows)

      await service.recomputeScores(report, new Map())

      expect(stepUpdate).toHaveBeenCalledWith(
        { score: 200 },
        { where: { id: ['b'] } },
      )
      expect(stepUpdate).toHaveBeenCalledWith(
        { score: 100 },
        { where: { id: ['a'] } },
      )
    })

    it('writes the steps that share a score together', async () => {
      subFindAll.mockResolvedValueOnce([
        { id: SUB_ID, weight: 20 },
        { id: 'sub-2', weight: 20 },
      ])
      stepFindAll.mockResolvedValueOnce([
        stepRow('a1', 1),
        stepRow('a2', 2),
        stepRow('b1', 1, 'sub-2'),
        stepRow('b2', 2, 'sub-2'),
      ])

      await service.recomputeScores(report, new Map())

      expect(stepUpdate.mock.calls).toEqual([
        [{ score: 100 }, { where: { id: ['a1', 'b1'] } }],
        [{ score: 200 }, { where: { id: ['a2', 'b2'] } }],
      ])
    })

    // 4,02% over 8 steps puts step 1 on 5.025, a tie at two decimals. The column
    // rounds it, so it has to arrive as it was computed.
    it('passes the score on unrounded', async () => {
      subFindAll.mockResolvedValueOnce([{ id: SUB_ID, weight: 4.02 }])
      const rows = Array.from({ length: 8 }, (_, i) =>
        stepRow(`s${i + 1}`, i + 1),
      )
      stepFindAll.mockResolvedValueOnce(rows)

      await service.recomputeScores(report, new Map())

      const perStep = (4.02 * 10) / 8
      rows.forEach((row, i) =>
        expect(stepUpdate).toHaveBeenCalledWith(
          { score: (i + 1) * perStep },
          { where: { id: [row.id] } },
        ),
      )
    })

    it('uses the weight as it was entered, not as it is stored', async () => {
      const entered = 100 / 12
      subFindAll.mockResolvedValueOnce([{ id: SUB_ID, weight: 8.3333 }])
      const rows = [stepRow('s1', 1), stepRow('s2', 2)]
      stepFindAll.mockResolvedValueOnce(rows)

      await service.recomputeScores(report, new Map([[SUB_ID, entered]]))

      expect(stepUpdate).toHaveBeenCalledWith(
        { score: 2 * ((entered * 10) / 2) },
        { where: { id: ['s2'] } },
      )
    })
  })

  describe('removeStep', () => {
    it('removes assignments then the step on remove', async () => {
      const destroy = jest.fn()
      stepFindByPk.mockResolvedValueOnce({
        id: STEP_ID,
        reportSubCriterionId: SUB_ID,
        destroy,
      })

      await service.removeStep(report, STEP_ID)

      expect(roleStepDestroy).toHaveBeenCalledWith({
        where: { reportSubCriterionStepId: STEP_ID },
      })
      expect(personalStepDestroy).toHaveBeenCalledWith({
        where: { reportSubCriterionStepId: STEP_ID },
      })
      expect(destroy).toHaveBeenCalled()
    })
  })
})
