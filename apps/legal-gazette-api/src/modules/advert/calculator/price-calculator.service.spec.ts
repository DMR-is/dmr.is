import * as Kennitala from 'kennitala'
import { Op } from 'sequelize'

import { InternalServerErrorException } from '@nestjs/common'
import { getModelToken } from '@nestjs/sequelize'
import { Test, TestingModule } from '@nestjs/testing'

import { getApplicationPreview } from '@dmr.is/legal-gazette-html'
import { LOGGER_PROVIDER } from '@dmr.is/logging'

import { StatusIdEnum } from '#src/core/enums/status.enum'
import { AdvertModel } from '#src/models/advert.model'
import { TBRCompanySettingsModel } from '#src/models/tbr-company-settings.model'
import { TypeIdEnum, TypeModel } from '#src/models/type.model'
import { IApplicationService } from '#src/modules/applications/application.service.interface'

import { PriceCalculatorService } from './price-calculator.service'
// Mock Kennitala module
jest.mock('kennitala')
jest.mock('@dmr.is/legal-gazette-html', () => ({
  ...jest.requireActual('@dmr.is/legal-gazette-html'),
  getApplicationPreview: jest.fn(),
}))
// Mock environment variables
const MOCK_ENV = {
  LG_TBR_CHARGE_CATEGORY_PERSON: 'RL1',
  LG_TBR_CHARGE_CATEGORY_COMPANY: 'RL2',
}
describe('PriceCalculatorService', () => {
  let service: PriceCalculatorService
  let tbrCompanySettingsModel: jest.Mocked<typeof TBRCompanySettingsModel>
  let advertFindAll: jest.Mock
  let advertScope: jest.Mock
  let logger: { warn: jest.Mock }
  // Test data factories
  const createMockCompany = (overrides = {}) => ({
    id: 'company-123',
    // eslint-disable-next-line local-rules/disallow-kennitalas
    nationalId: '5402696029', // Valid company ID
    name: 'Test Company ehf.',
    email: 'test@company.is',
    phone: '+3545551234',
    active: true,
    code: 'TEST001',
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  })
  beforeAll(() => {
    // Set environment variables
    Object.entries(MOCK_ENV).forEach(([key, value]) => {
      process.env[key] = value
    })
  })
  afterAll(() => {
    // Clean up environment variables
    Object.keys(MOCK_ENV).forEach((key) => {
      delete process.env[key]
    })
  })
  beforeEach(async () => {
    jest.clearAllMocks()
    // Mock isPersonKennitala - return true for IDs starting with 0-3, false for 4-9
    jest
      .mocked(Kennitala.isPersonKennitala)
      .mockImplementation((id: string) => {
        const firstDigit = parseInt(id[0], 10)
        return firstDigit <= 3
      })
    // Create mock implementations
    const mockLogger = {
      info: jest.fn(),
      error: jest.fn(),
      warn: jest.fn(),
      debug: jest.fn(),
    }
    const mockApplicationService = {
      getApplicationById: jest.fn(),
      previewApplication: jest.fn(),
    }
    advertFindAll = jest.fn()
    const mockAdvertModel = {
      scope: jest.fn().mockReturnValue({ findAll: advertFindAll }),
    }
    advertScope = mockAdvertModel.scope
    logger = mockLogger
    const mockTypeModel = {}
    const mockTbrCompanySettingsModel = {
      findOne: jest.fn(),
    }
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PriceCalculatorService,
        {
          provide: LOGGER_PROVIDER,
          useValue: mockLogger,
        },
        {
          provide: IApplicationService,
          useValue: mockApplicationService,
        },
        {
          provide: getModelToken(AdvertModel),
          useValue: mockAdvertModel,
        },
        {
          provide: getModelToken(TypeModel),
          useValue: mockTypeModel,
        },
        {
          provide: getModelToken(TBRCompanySettingsModel),
          useValue: mockTbrCompanySettingsModel,
        },
      ],
    }).compile()
    service = module.get<PriceCalculatorService>(PriceCalculatorService)
    tbrCompanySettingsModel = module.get(getModelToken(TBRCompanySettingsModel))
  })
  // ==========================================
  // getChargeCategory Tests
  // ==========================================
  describe('getChargeCategory', () => {
    describe('person national IDs', () => {
      it('should return RL1 for personal national ID', async () => {
        const personalId = '0101801234' // Personal ID (starts with 0-3)
        const result = await service.getChargeCategory(personalId)
        expect(result).toBe('RL1')
        expect(tbrCompanySettingsModel.findOne).not.toHaveBeenCalled()
      })
      it('should not query TBRCompanySettingsModel for person IDs', async () => {
        const personalId = '1503902119'
        await service.getChargeCategory(personalId)
        expect(tbrCompanySettingsModel.findOne).not.toHaveBeenCalled()
      })
      it('should throw error when LG_TBR_CHARGE_CATEGORY_PERSON is not set', async () => {
        delete process.env.LG_TBR_CHARGE_CATEGORY_PERSON
        const personalId = '0101801234'
        await expect(service.getChargeCategory(personalId)).rejects.toThrow(
          InternalServerErrorException,
        )
        await expect(service.getChargeCategory(personalId)).rejects.toThrow(
          'LG_TBR_CHARGE_CATEGORY_PERSON environment variable not set',
        )
        // Restore env var
        process.env.LG_TBR_CHARGE_CATEGORY_PERSON = 'RL1'
      })
    })
    describe('company national IDs - active companies', () => {
      it('should return RL2 for active company in TBR settings', async () => {
        // eslint-disable-next-line local-rules/disallow-kennitalas
        const companyId = '5402696029' // Company ID (starts with 4-9)
        tbrCompanySettingsModel.findOne.mockResolvedValue(
          createMockCompany({
            nationalId: companyId,
            active: true,
          }) as unknown as TBRCompanySettingsModel,
        )
        const result = await service.getChargeCategory(companyId)
        expect(result).toBe('RL2')
        expect(tbrCompanySettingsModel.findOne).toHaveBeenCalledWith({
          where: {
            nationalId: companyId,
            active: true,
          },
        })
      })
      it('should query TBRCompanySettingsModel with correct filters', async () => {
        // eslint-disable-next-line local-rules/disallow-kennitalas
        const companyId = '6509142340'
        tbrCompanySettingsModel.findOne.mockResolvedValue(
          createMockCompany({
            nationalId: companyId,
          }) as unknown as TBRCompanySettingsModel,
        )
        await service.getChargeCategory(companyId)
        expect(tbrCompanySettingsModel.findOne).toHaveBeenCalledWith({
          where: {
            nationalId: companyId,
            active: true,
          },
        })
      })
      it('should throw error when LG_TBR_CHARGE_CATEGORY_COMPANY is not set for active company', async () => {
        delete process.env.LG_TBR_CHARGE_CATEGORY_COMPANY
        // eslint-disable-next-line local-rules/disallow-kennitalas
        const companyId = '5402696029'
        tbrCompanySettingsModel.findOne.mockResolvedValue(
          createMockCompany({
            nationalId: companyId,
          }) as unknown as TBRCompanySettingsModel,
        )
        await expect(service.getChargeCategory(companyId)).rejects.toThrow(
          InternalServerErrorException,
        )
        await expect(service.getChargeCategory(companyId)).rejects.toThrow(
          'LG_TBR_CHARGE_CATEGORY_COMPANY environment variable not set',
        )
        // Restore env var
        process.env.LG_TBR_CHARGE_CATEGORY_COMPANY = 'RL2'
      })
    })
    describe('company national IDs - not found or inactive', () => {
      it('should return RL1 when company is not found in TBR settings', async () => {
        // eslint-disable-next-line local-rules/disallow-kennitalas
        const companyId = '5402696029'
        tbrCompanySettingsModel.findOne.mockResolvedValue(null)
        const result = await service.getChargeCategory(companyId)
        expect(result).toBe('RL1')
        expect(tbrCompanySettingsModel.findOne).toHaveBeenCalledWith({
          where: {
            nationalId: companyId,
            active: true,
          },
        })
      })
      it('should return RL1 when company is inactive', async () => {
        // eslint-disable-next-line local-rules/disallow-kennitalas
        const companyId = '5402696029'
        // findOne returns null because active: true filter excludes inactive companies
        tbrCompanySettingsModel.findOne.mockResolvedValue(null)
        const result = await service.getChargeCategory(companyId)
        expect(result).toBe('RL1')
      })
      it('should throw error when LG_TBR_CHARGE_CATEGORY_PERSON is not set for inactive company', async () => {
        delete process.env.LG_TBR_CHARGE_CATEGORY_PERSON
        // eslint-disable-next-line local-rules/disallow-kennitalas
        const companyId = '5402696029'
        tbrCompanySettingsModel.findOne.mockResolvedValue(null)
        await expect(service.getChargeCategory(companyId)).rejects.toThrow(
          InternalServerErrorException,
        )
        await expect(service.getChargeCategory(companyId)).rejects.toThrow(
          'LG_TBR_CHARGE_CATEGORY_PERSON environment variable not set',
        )
        // Restore env var
        process.env.LG_TBR_CHARGE_CATEGORY_PERSON = 'RL1'
      })
    })
    describe('edge cases', () => {
      it('should handle Kennitala.isPerson() returning false for company IDs', async () => {
        // eslint-disable-next-line local-rules/disallow-kennitalas
        const companyId = '4709201230' // Company ID
        tbrCompanySettingsModel.findOne.mockResolvedValue(null)
        expect(Kennitala.isPersonKennitala(companyId)).toBe(false)
        const result = await service.getChargeCategory(companyId)
        expect(result).toBe('RL1')
        expect(tbrCompanySettingsModel.findOne).toHaveBeenCalled()
      })
      it('should handle database errors when querying TBRCompanySettingsModel', async () => {
        // eslint-disable-next-line local-rules/disallow-kennitalas
        const companyId = '5402696029'
        const dbError = new Error('Database connection lost')
        tbrCompanySettingsModel.findOne.mockRejectedValue(dbError)
        await expect(service.getChargeCategory(companyId)).rejects.toThrow(
          'Database connection lost',
        )
      })
    })
    describe('logging', () => {
      it('should log when TBR company is found', async () => {
        const mockLogger = service['logger']
        // eslint-disable-next-line local-rules/disallow-kennitalas
        const companyId = '5402696029'
        const mockCompany = createMockCompany({
          nationalId: companyId,
          name: 'Hugsmíðjan ehf.',
        })
        tbrCompanySettingsModel.findOne.mockResolvedValue(
          mockCompany as unknown as TBRCompanySettingsModel,
        )
        await service.getChargeCategory(companyId)
        expect(mockLogger.info).toHaveBeenCalledWith(
          'TBR company found for charge category',
          expect.objectContaining({
            nationalId: companyId,
            companyName: 'Hugsmíðjan ehf.',
            context: 'PriceCalculatorService',
          }),
        )
      })
      it('should log when TBR company is not found or inactive', async () => {
        const mockLogger = service['logger']
        // eslint-disable-next-line local-rules/disallow-kennitalas
        const companyId = '5402696029'
        tbrCompanySettingsModel.findOne.mockResolvedValue(null)
        await service.getChargeCategory(companyId)
        expect(mockLogger.info).toHaveBeenCalledWith(
          'TBR company not found or inactive, using person charge category',
          expect.objectContaining({
            nationalId: companyId,
            context: 'PriceCalculatorService',
          }),
        )
      })
    })
  })
  // ==========================================
  // getApplicationAdvertPrice Tests
  // ==========================================
  describe('getApplicationAdvertPrice', () => {
    const APPLICATION_ID = 'application-123'
    // Only the fields the aggregation reads are needed
    const createMockAdvert = (overrides = {}) => ({
      id: 'advert-1',
      estimatedPrice: 1500,
      transaction: null,
      ...overrides,
    })
    it('should sum the estimates of adverts that have not been charged', async () => {
      advertFindAll.mockResolvedValue([
        createMockAdvert({ id: 'advert-1' }),
        createMockAdvert({ id: 'advert-2' }),
      ])
      const result = await service.getApplicationAdvertPrice(APPLICATION_ID)
      expect(result).toEqual({ totalPrice: 3000, isEstimate: true })
    })
    it('should add rather than concatenate prices returned as strings by the pg driver', async () => {
      // `numeric` columns come back as strings, so a flat fee arrives as '1500'
      advertFindAll.mockResolvedValue([
        createMockAdvert({ id: 'advert-1', estimatedPrice: '1500' }),
        createMockAdvert({ id: 'advert-2', estimatedPrice: '1500' }),
        createMockAdvert({
          id: 'advert-3',
          transaction: { totalPrice: '1480' },
        }),
      ])
      const result = await service.getApplicationAdvertPrice(APPLICATION_ID)
      expect(result).toEqual({ totalPrice: 4480, isEstimate: true })
      expect(typeof result.totalPrice).toBe('number')
    })
    it('should omit the total when a price is not numeric', async () => {
      advertFindAll.mockResolvedValue([
        createMockAdvert({ id: 'advert-1', estimatedPrice: 'not-a-number' }),
      ])
      const result = await service.getApplicationAdvertPrice(APPLICATION_ID)
      expect(result).toEqual({ isEstimate: true })
    })
    it('should use the charged price and not flag an estimate when every advert is charged', async () => {
      advertFindAll.mockResolvedValue([
        createMockAdvert({
          id: 'advert-1',
          estimatedPrice: 1500,
          transaction: { totalPrice: 1480 },
        }),
        createMockAdvert({
          id: 'advert-2',
          estimatedPrice: 1500,
          transaction: { totalPrice: 1500 },
        }),
      ])
      const result = await service.getApplicationAdvertPrice(APPLICATION_ID)
      expect(result).toEqual({ totalPrice: 2980, isEstimate: false })
    })
    it('should mix charged and estimated prices and flag the total as an estimate', async () => {
      advertFindAll.mockResolvedValue([
        createMockAdvert({ id: 'advert-1', transaction: { totalPrice: 1480 } }),
        createMockAdvert({ id: 'advert-2', estimatedPrice: 2000 }),
      ])
      const result = await service.getApplicationAdvertPrice(APPLICATION_ID)
      expect(result).toEqual({ totalPrice: 3480, isEstimate: true })
    })
    it('should omit the total when an advert price cannot be estimated', async () => {
      advertFindAll.mockResolvedValue([
        createMockAdvert({ id: 'advert-1' }),
        createMockAdvert({ id: 'advert-2', estimatedPrice: null }),
      ])
      const result = await service.getApplicationAdvertPrice(APPLICATION_ID)
      expect(result).toEqual({ isEstimate: true })
      expect(result.totalPrice).toBeUndefined()
      expect(logger.warn).toHaveBeenCalledWith(
        'Could not estimate the price of an advert, omitting the application total',
        expect.objectContaining({
          applicationId: APPLICATION_ID,
          advertId: 'advert-2',
          context: 'PriceCalculatorService',
        }),
      )
    })
    it('should omit the total when the application has no adverts', async () => {
      advertFindAll.mockResolvedValue([])
      const result = await service.getApplicationAdvertPrice(APPLICATION_ID)
      expect(result).toEqual({ isEstimate: true })
    })
    it('should load adverts with the detailed scope, excluding rejected and withdrawn ones', async () => {
      advertFindAll.mockResolvedValue([createMockAdvert()])
      await service.getApplicationAdvertPrice(APPLICATION_ID)
      expect(advertScope).toHaveBeenCalledWith('detailed')
      expect(advertFindAll).toHaveBeenCalledWith({
        where: {
          applicationId: APPLICATION_ID,
          statusId: {
            [Op.notIn]: [StatusIdEnum.REJECTED, StatusIdEnum.WITHDRAWN],
          },
        },
      })
    })
  })
})

describe('PriceCalculatorService - getEstimatedPriceForApplication', () => {
  let service: PriceCalculatorService
  let findByPkOrThrow: jest.Mock

  const givenApplication = (
    typeId: string,
    html: string,
    previewHtml = html,
  ) => {
    jest
      .mocked(getApplicationPreview)
      .mockReturnValue({ html: previewHtml, error: null } as any)
    applicationService.getApplicationById.mockResolvedValue({
      type: 'COMMON',
      answers: { fields: { type: { id: typeId }, html } },
    })
  }

  const applicationService = { getApplicationById: jest.fn() }

  beforeEach(async () => {
    jest.clearAllMocks()
    findByPkOrThrow = jest.fn().mockResolvedValue({
      feeCode: [{ value: 1500, isMultiplied: false }],
    })

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PriceCalculatorService,
        {
          provide: LOGGER_PROVIDER,
          useValue: { info: jest.fn(), error: jest.fn(), warn: jest.fn() },
        },
        { provide: IApplicationService, useValue: applicationService },
        { provide: getModelToken(AdvertModel), useValue: {} },
        { provide: getModelToken(TypeModel), useValue: { findByPkOrThrow } },
        { provide: getModelToken(TBRCompanySettingsModel), useValue: {} },
      ],
    }).compile()

    service = module.get(PriceCalculatorService)
  })

  it('estimates a foreclosure per property', async () => {
    givenApplication(
      TypeIdEnum.FORECLOSURE.toLowerCase(),
      '<p>Heiti eignar: A</p><p>Heiti eignar: B</p><p>Heiti eignar: C</p>',
    )

    await expect(
      service.getEstimatedPriceForApplication('application-1'),
    ).resolves.toBe(4500)
  })

  it('counts the advert body, not the additional text in the preview', async () => {
    const body = '<p>Heiti eignar: A</p><p>Heiti eignar: B</p>'
    givenApplication(
      TypeIdEnum.FORECLOSURE.toLowerCase(),
      body,
      `${body}<p>Viðbótartexti: Heiti eignar: C</p>`,
    )

    await expect(
      service.getEstimatedPriceForApplication('application-1'),
    ).resolves.toBe(3000)
  })

  it('estimates a body stored as base64 the same as one stored as HTML', async () => {
    const body = '<p>Heiti eignar: A</p><p>Heiti eignar: B</p>'
    givenApplication(
      TypeIdEnum.FORECLOSURE,
      Buffer.from(body).toString('base64'),
      body,
    )

    await expect(
      service.getEstimatedPriceForApplication('application-1'),
    ).resolves.toBe(3000)
  })

  it('estimates the flat fee for other types', async () => {
    givenApplication('type-123', '<p>Heiti eignar: A</p><p>Heiti eignar: B</p>')

    await expect(
      service.getEstimatedPriceForApplication('application-1'),
    ).resolves.toBe(1500)
  })
})
