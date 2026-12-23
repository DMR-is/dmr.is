import { Transaction } from 'sequelize'
import { Sequelize } from 'sequelize-typescript'

import { BadRequestException, NotFoundException } from '@nestjs/common'
import { getModelToken } from '@nestjs/sequelize'
import { Test, TestingModule } from '@nestjs/testing'

import { LOGGER_PROVIDER } from '@dmr.is/logging'

import { AdvertModel, AdvertTemplateType } from '#src/models/advert.model'
import { ForeclosureModel } from '#src/models/foreclosure.model'
import { ForeclosurePropertyModel } from '#src/models/foreclosure-property.model'
import { StatusIdEnum } from '#src/models/status.model'
import { TypeIdEnum } from '#src/models/type.model'
import { IAdvertService } from '#src/modules/advert/advert.service.interface'

import { ForeclosureService } from './foreclosure.service'
const TRANSACTION = { id: 'tx' }

/** The advert row syncFeeQuantity reads: an uncharged template foreclosure. */
const templateForeclosureAdvert = (
  overrides: Record<string, unknown> = {},
) => ({
  id: 'advert-123',
  typeId: TypeIdEnum.FORECLOSURE,
  templateType: AdvertTemplateType.FORECLOSURE,
  content: null,
  feeQuantity: 1,
  transactionId: null,
  legacyId: null,
  ...overrides,
})

const createMockAdvertModel = () => {
  const findByPk = jest.fn().mockResolvedValue(templateForeclosureAdvert())
  return {
    update: jest.fn(),
    findByPk,
    unscoped: jest.fn(() => ({ findByPk })),
  }
}

describe('ForeclosureService - Text fields', () => {
  let service: ForeclosureService
  let advertService: jest.Mocked<IAdvertService>
  let foreclosureModel: typeof ForeclosureModel
  let foreclosurePropertyModel: typeof ForeclosurePropertyModel
  const mockLogger = {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  }
  const mockAdvertService = {
    createAdvert: jest.fn(),
    markAdvertAsWithdrawn: jest.fn(),
  }
  const mockForeclosureModel = {
    create: jest.fn(),
    findByPkOrThrow: jest.fn(),
  }
  const mockForeclosurePropertyModel = {
    create: jest.fn(),
    destroy: jest.fn(),
    count: jest.fn().mockResolvedValue(1),
  }
  const mockAdvertModel = createMockAdvertModel()
  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ForeclosureService,
        {
          provide: LOGGER_PROVIDER,
          useValue: mockLogger,
        },
        {
          provide: IAdvertService,
          useValue: mockAdvertService,
        },
        {
          provide: getModelToken(ForeclosureModel),
          useValue: mockForeclosureModel,
        },
        {
          provide: getModelToken(ForeclosurePropertyModel),
          useValue: mockForeclosurePropertyModel,
        },
        {
          provide: getModelToken(AdvertModel),
          useValue: mockAdvertModel,
        },
        {
          provide: Sequelize,
          useValue: { transaction: jest.fn((cb: any) => cb(TRANSACTION)) },
        },
      ],
    }).compile()
    service = module.get<ForeclosureService>(ForeclosureService)
    advertService = module.get(IAdvertService)
    foreclosureModel = module.get(getModelToken(ForeclosureModel))
    foreclosurePropertyModel = module.get(
      getModelToken(ForeclosurePropertyModel),
    )
    // Reset mocks
    jest.clearAllMocks()
  })
  describe('createForeclosureSale', () => {
    const mockAdvertId = 'advert-123'
    const mockForeclosureId = 'foreclosure-456'
    beforeEach(() => {
      advertService.createAdvert.mockResolvedValue({ id: mockAdvertId } as any)
      mockForeclosureModel.create.mockResolvedValue({
        id: mockForeclosureId,
        advertId: mockAdvertId,
        reload: jest.fn().mockResolvedValue(undefined),
        fromModel: jest.fn().mockReturnValue({
          id: mockForeclosureId,
          advertId: mockAdvertId,
          properties: [],
        }),
      } as any)
    })
    it('should store the text fields as typed', async () => {
      const property = {
        propertyName: 'Íbúð "0101" & geymsla',
        propertyNumber: '001',
        propertyTotalPrice: 1000000,
        claimant: 'Banki & <sjóður> hf.',
        respondent: "Jón's ehf.",
      }
      const input = {
        foreclosureRegion: 'Reykjavík & Hafnarfjörður',
        foreclosureAddress: 'Laugavegur 1 "bakhús"',
        foreclosureDate: '2026-01-15T00:00:00Z',
        caseNumberIdentifier: 'CASE-001',
        responsibleParty: {
          name: 'Sýslumaður & <embætti>',
          nationalId: '1234567890',
          signature: {
            name: 'Jón "Nonni" Jónsson',
            date: new Date('2026-01-15T00:00:00Z'),
            location: 'Reykjavík & Kópavogur',
            onBehalfOf: "Jón & synir's",
          },
        },
        properties: [property],
      }

      await service.createForeclosureSale(input as any)

      expect(advertService.createAdvert).toHaveBeenCalledWith(
        expect.objectContaining({
          title: 'Nauðungarsölur - Reykjavík & Hafnarfjörður',
          createdBy: 'Sýslumaður & <embætti>',
          signature: {
            name: 'Jón "Nonni" Jónsson',
            date: new Date('2026-01-15T00:00:00Z'),
            location: 'Reykjavík & Kópavogur',
            onBehalfOf: "Jón & synir's",
          },
        }),
      )
      expect(mockForeclosureModel.create).toHaveBeenCalledWith(
        expect.objectContaining({
          foreclosureAddress: 'Laugavegur 1 "bakhús"',
          foreclosureRegion: 'Reykjavík & Hafnarfjörður',
          properties: [property],
        }),
        expect.any(Object),
      )
    })
  })
  describe('createForeclosureProperty', () => {
    const mockPropertyId = 'property-789'
    const mockForeclosureId = 'foreclosure-456'
    beforeEach(() => {
      // Mock foreclosure with editable advert status
      mockForeclosureModel.findByPkOrThrow = jest.fn().mockResolvedValue({
        id: mockForeclosureId,
        advert: {
          id: 'advert-123',
          statusId: StatusIdEnum.SUBMITTED,
        },
      } as any)
      mockForeclosurePropertyModel.create = jest.fn().mockResolvedValue({
        id: mockPropertyId,
        reload: jest.fn().mockResolvedValue(undefined),
        fromModel: jest.fn().mockReturnValue({
          id: mockPropertyId,
        }),
      } as any)
    })
    it('should store the text fields as typed', async () => {
      const input = {
        propertyName: 'Íbúð "0101" & geymsla',
        propertyNumber: '002',
        propertyTotalPrice: 5000000,
        claimant: 'Banki & <sjóður> hf.',
        respondent: "Jón's ehf.",
      }

      await service.createForeclosureProperty(mockForeclosureId, input)

      expect(mockForeclosurePropertyModel.create).toHaveBeenCalledWith(
        { foreclosureId: mockForeclosureId, ...input },
        expect.any(Object),
      )
    })
  })
})
describe('ForeclosureService - Status Protection', () => {
  let service: ForeclosureService
  let foreclosureModel: jest.Mocked<typeof ForeclosureModel>
  let foreclosurePropertyModel: jest.Mocked<typeof ForeclosurePropertyModel>
  let mockAdvertModel: ReturnType<typeof createMockAdvertModel>
  const mockLogger = {
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    debug: jest.fn(),
  }
  const mockAdvertService = {
    createAdvert: jest.fn(),
    markAdvertAsWithdrawn: jest.fn(),
  }
  beforeEach(async () => {
    const mockForeclosureModel = {
      findByPkOrThrow: jest.fn(),
    }
    const mockForeclosurePropertyModel = {
      create: jest.fn(),
      findOneOrThrow: jest.fn(),
      destroy: jest.fn(),
      count: jest.fn().mockResolvedValue(3),
    }
    mockAdvertModel = createMockAdvertModel()
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        ForeclosureService,
        {
          provide: LOGGER_PROVIDER,
          useValue: mockLogger,
        },
        {
          provide: IAdvertService,
          useValue: mockAdvertService,
        },
        {
          provide: getModelToken(ForeclosureModel),
          useValue: mockForeclosureModel,
        },
        {
          provide: getModelToken(ForeclosurePropertyModel),
          useValue: mockForeclosurePropertyModel,
        },
        {
          provide: getModelToken(AdvertModel),
          useValue: mockAdvertModel,
        },
        {
          provide: Sequelize,
          useValue: { transaction: jest.fn((cb: any) => cb(TRANSACTION)) },
        },
      ],
    }).compile()
    service = module.get<ForeclosureService>(ForeclosureService)
    foreclosureModel = module.get(getModelToken(ForeclosureModel))
    foreclosurePropertyModel = module.get(
      getModelToken(ForeclosurePropertyModel),
    )
  })
  describe('createForeclosureProperty', () => {
    const createDto = {
      propertyName: 'Test Property',
      propertyNumber: '123',
      propertyTotalPrice: 1000000,
      claimant: 'Test Claimant',
      respondent: 'Test Respondent',
    }
    const createMockForeclosure = (statusId: string) => ({
      id: 'foreclosure-123',
      advertId: 'advert-123',
      advert: { id: 'advert-123', statusId },
    })
    const createMockProperty = () => ({
      id: 'property-123',
      foreclosureId: 'foreclosure-123',
      propertyName: 'Test Property',
      reload: jest.fn(),
      fromModel: jest.fn().mockReturnValue({
        id: 'property-123',
        propertyName: 'Test Property',
      }),
    })
    it('should allow property creation when advert is SUBMITTED', async () => {
      const foreclosure = createMockForeclosure(
        'cd3bf301-52a1-493e-8c80-a391c310c840',
      )
      const property = createMockProperty()
      foreclosureModel.findByPkOrThrow.mockResolvedValue(foreclosure as any)
      foreclosurePropertyModel.create.mockResolvedValue(property as any)
      await expect(
        service.createForeclosureProperty('foreclosure-123', createDto),
      ).resolves.not.toThrow()
      expect(foreclosurePropertyModel.create).toHaveBeenCalled()
    })
    it('should allow property creation when advert is IN_PROGRESS', async () => {
      const foreclosure = createMockForeclosure(
        '7ef679c4-4f66-4892-b6ad-ee05e0be4359',
      )
      const property = createMockProperty()
      foreclosureModel.findByPkOrThrow.mockResolvedValue(foreclosure as any)
      foreclosurePropertyModel.create.mockResolvedValue(property as any)
      await expect(
        service.createForeclosureProperty('foreclosure-123', createDto),
      ).resolves.not.toThrow()
    })
    it('should throw BadRequestException when advert is PUBLISHED', async () => {
      const foreclosure = createMockForeclosure(
        'bd835a1d-0ecb-4aa4-9910-b5e60c30dced',
      )
      foreclosureModel.findByPkOrThrow.mockResolvedValue(foreclosure as any)
      await expect(
        service.createForeclosureProperty('foreclosure-123', createDto),
      ).rejects.toThrow('Cannot modify foreclosure property')
      expect(foreclosurePropertyModel.create).not.toHaveBeenCalled()
    })
    it('should throw BadRequestException when advert is REJECTED', async () => {
      const foreclosure = createMockForeclosure(
        'f3a0b1c4-2d5e-4a7b-8c6f-9d1e0f3a2b8c',
      )
      foreclosureModel.findByPkOrThrow.mockResolvedValue(foreclosure as any)
      await expect(
        service.createForeclosureProperty('foreclosure-123', createDto),
      ).rejects.toThrow('Cannot modify foreclosure property')
      expect(foreclosurePropertyModel.create).not.toHaveBeenCalled()
    })
    it('should throw BadRequestException when advert is WITHDRAWN', async () => {
      const foreclosure = createMockForeclosure(
        'e2f3b1c4-2d5e-4a7b-8c6f-9d1e0f3a2b8c',
      )
      foreclosureModel.findByPkOrThrow.mockResolvedValue(foreclosure as any)
      await expect(
        service.createForeclosureProperty('foreclosure-123', createDto),
      ).rejects.toThrow('Cannot modify foreclosure property')
      expect(foreclosurePropertyModel.create).not.toHaveBeenCalled()
    })
    it('should fetch foreclosure with advert and statusId before creation', async () => {
      const foreclosure = createMockForeclosure(
        'cd3bf301-52a1-493e-8c80-a391c310c840',
      )
      const property = createMockProperty()
      foreclosureModel.findByPkOrThrow.mockResolvedValue(foreclosure as any)
      foreclosurePropertyModel.create.mockResolvedValue(property as any)
      await service.createForeclosureProperty('foreclosure-123', createDto)
      expect(foreclosureModel.findByPkOrThrow).toHaveBeenCalledWith(
        'foreclosure-123',
        expect.objectContaining({
          include: expect.arrayContaining([
            expect.objectContaining({
              attributes: ['id', 'statusId'],
            }),
          ]),
        }),
      )
    })
  })
  describe('fee quantity', () => {
    const editableForeclosure = {
      id: 'foreclosure-123',
      advertId: 'advert-123',
      advert: { id: 'advert-123', statusId: StatusIdEnum.SUBMITTED },
    }

    it('recounts the properties after one is added', async () => {
      foreclosureModel.findByPkOrThrow.mockResolvedValue(
        editableForeclosure as any,
      )
      foreclosurePropertyModel.create.mockResolvedValue({
        reload: jest.fn(),
        fromModel: jest.fn(),
      } as any)

      await service.createForeclosureProperty('foreclosure-123', {
        propertyName: 'Eign',
        propertyNumber: '123',
        propertyTotalPrice: 1,
        claimant: 'A',
        respondent: 'B',
      })

      expect(foreclosurePropertyModel.create).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ transaction: TRANSACTION }),
      )
      expect(foreclosurePropertyModel.count).toHaveBeenCalledWith({
        where: { foreclosureId: 'foreclosure-123' },
        transaction: TRANSACTION,
      })
      expect(mockAdvertModel.update).toHaveBeenCalledWith(
        { feeQuantity: 3 },
        {
          where: { id: 'advert-123', transactionId: null, legacyId: null },
          transaction: TRANSACTION,
        },
      )
      // Lock, write, then count, then update - a count before the write is
      // stale, and the lock must precede both so a concurrent request waits.
      expect(mockAdvertModel.findByPk).toHaveBeenCalledWith(
        'advert-123',
        expect.objectContaining({
          transaction: TRANSACTION,
          lock: Transaction.LOCK.NO_KEY_UPDATE,
        }),
      )
      const order = [
        mockAdvertModel.findByPk,
        foreclosurePropertyModel.create,
        foreclosurePropertyModel.count,
        mockAdvertModel.update,
      ].map((fn) => (fn as jest.Mock).mock.invocationCallOrder[0])
      expect(order).toEqual([...order].sort((a, b) => a - b))
    })

    it('recounts the properties after one is deleted', async () => {
      foreclosureModel.findByPkOrThrow.mockResolvedValue(
        editableForeclosure as any,
      )
      const destroy = jest.fn()
      foreclosurePropertyModel.findOneOrThrow.mockResolvedValue({
        destroy,
      } as any)

      await service.deletePropertyFromForeclosure('foreclosure-123', '123')

      expect(destroy).toHaveBeenCalledWith({
        force: true,
        transaction: TRANSACTION,
      })
      expect(mockAdvertModel.update).toHaveBeenCalledWith(
        { feeQuantity: 3 },
        {
          where: { id: 'advert-123', transactionId: null, legacyId: null },
          transaction: TRANSACTION,
        },
      )
      expect(mockAdvertModel.findByPk).toHaveBeenCalledWith(
        'advert-123',
        expect.objectContaining({
          transaction: TRANSACTION,
          lock: Transaction.LOCK.NO_KEY_UPDATE,
        }),
      )
      const order = [
        mockAdvertModel.findByPk,
        destroy,
        foreclosurePropertyModel.count,
        mockAdvertModel.update,
      ].map((fn) => (fn as jest.Mock).mock.invocationCallOrder[0])
      expect(order).toEqual([...order].sort((a, b) => a - b))
    })

    const deleteProperty = async () => {
      foreclosureModel.findByPkOrThrow.mockResolvedValue(
        editableForeclosure as any,
      )
      foreclosurePropertyModel.findOneOrThrow.mockResolvedValue({
        destroy: jest.fn(),
      } as any)
      await service.deletePropertyFromForeclosure('foreclosure-123', '123')
    }

    it('does not give a quantity to a template advert retyped away from foreclosures', async () => {
      mockAdvertModel.findByPk.mockResolvedValue(
        templateForeclosureAdvert({ typeId: 'other-type', feeQuantity: null }),
      )

      await deleteProperty()

      expect(mockAdvertModel.update).not.toHaveBeenCalled()
    })

    it('keeps the quantity of a charged advert', async () => {
      mockAdvertModel.findByPk.mockResolvedValue(
        templateForeclosureAdvert({ transactionId: 'transaction-1' }),
      )

      await deleteProperty()

      expect(mockAdvertModel.update).not.toHaveBeenCalled()
    })

    it('keeps the quantity of a legacy advert', async () => {
      mockAdvertModel.findByPk.mockResolvedValue(
        templateForeclosureAdvert({ legacyId: 'legacy-1' }),
      )

      await deleteProperty()

      expect(mockAdvertModel.update).not.toHaveBeenCalled()
    })

    it('warns when the last property is deleted', async () => {
      foreclosurePropertyModel.count.mockResolvedValue(0)

      await deleteProperty()

      expect(mockAdvertModel.update).toHaveBeenCalledWith(
        { feeQuantity: 0 },
        expect.anything(),
      )
      expect(mockLogger.warn).toHaveBeenCalledWith(
        expect.stringContaining('zero items'),
        expect.objectContaining({ advertId: 'advert-123' }),
      )
    })

    it('does not touch the quantity when the advert is no longer editable', async () => {
      foreclosureModel.findByPkOrThrow.mockResolvedValue({
        ...editableForeclosure,
        advert: { id: 'advert-123', statusId: StatusIdEnum.PUBLISHED },
      } as any)

      await expect(
        service.deletePropertyFromForeclosure('foreclosure-123', '123'),
      ).rejects.toThrow()
      expect(mockAdvertModel.update).not.toHaveBeenCalled()
    })
  })
  describe('locked advert row', () => {
    const editableForeclosure = {
      id: 'foreclosure-123',
      advertId: 'advert-123',
      advert: { id: 'advert-123', statusId: StatusIdEnum.SUBMITTED },
    }

    beforeEach(() => {
      foreclosureModel.findByPkOrThrow.mockResolvedValue(
        editableForeclosure as any,
      )
      foreclosurePropertyModel.findOneOrThrow.mockResolvedValue({
        destroy: jest.fn(),
      } as any)
      // The pre-transaction read says editable; the locked read says a
      // publish finished in between.
      mockAdvertModel.findByPk.mockResolvedValue(
        templateForeclosureAdvert({ statusId: StatusIdEnum.PUBLISHED }),
      )
    })

    it('rejects an add when the locked row is PUBLISHED and writes nothing', async () => {
      await expect(
        service.createForeclosureProperty('foreclosure-123', {
          propertyName: 'Eign',
          propertyNumber: '1',
          propertyTotalPrice: 1,
          claimant: 'a',
          respondent: 'b',
        }),
      ).rejects.toThrow(BadRequestException)

      expect(foreclosurePropertyModel.create).not.toHaveBeenCalled()
      expect(mockAdvertModel.update).not.toHaveBeenCalled()
    })

    it('throws NotFound when the locked read finds no advert, creating nothing', async () => {
      mockAdvertModel.findByPk.mockResolvedValue(null)

      await expect(
        service.createForeclosureProperty('foreclosure-123', {
          propertyName: 'Eign',
          propertyNumber: '1',
          propertyTotalPrice: 1,
          claimant: 'a',
          respondent: 'b',
        }),
      ).rejects.toThrow(NotFoundException)

      expect(foreclosurePropertyModel.create).not.toHaveBeenCalled()
    })

    it('throws NotFound when the locked read finds no advert, destroying nothing', async () => {
      const destroy = jest.fn()
      foreclosurePropertyModel.findOneOrThrow.mockResolvedValue({
        destroy,
      } as any)
      mockAdvertModel.findByPk.mockResolvedValue(null)

      await expect(
        service.deletePropertyFromForeclosure('foreclosure-123', '123'),
      ).rejects.toThrow(NotFoundException)

      expect(destroy).not.toHaveBeenCalled()
    })

    it('rejects a delete when the locked row is PUBLISHED and destroys nothing', async () => {
      const destroy = jest.fn()
      foreclosurePropertyModel.findOneOrThrow.mockResolvedValue({
        destroy,
      } as any)

      await expect(
        service.deletePropertyFromForeclosure('foreclosure-123', '123'),
      ).rejects.toThrow(BadRequestException)

      expect(destroy).not.toHaveBeenCalled()
      expect(mockAdvertModel.update).not.toHaveBeenCalled()
    })

    it('locks the unscoped advert row FOR NO KEY UPDATE and reads its status', async () => {
      mockAdvertModel.findByPk.mockResolvedValue(templateForeclosureAdvert())
      foreclosurePropertyModel.create.mockResolvedValue({
        reload: jest.fn(),
        fromModel: jest.fn(),
      } as any)

      await service.createForeclosureProperty('foreclosure-123', {
        propertyName: 'Eign',
        propertyNumber: '1',
        propertyTotalPrice: 1,
        claimant: 'a',
        respondent: 'b',
      })

      // A scoped read would add the detailed scope's outer joins, which
      // FOR UPDATE cannot combine with.
      expect(mockAdvertModel.unscoped).toHaveBeenCalled()
      expect(mockAdvertModel.findByPk).toHaveBeenCalledWith(
        'advert-123',
        expect.objectContaining({
          attributes: expect.arrayContaining(['id', 'statusId']),
          transaction: TRANSACTION,
          lock: Transaction.LOCK.NO_KEY_UPDATE,
        }),
      )
    })
  })
  describe('deletePropertyFromForeclosure', () => {
    const createMockForeclosure = (statusId: string) => ({
      id: 'foreclosure-123',
      advertId: 'advert-123',
      advert: { id: 'advert-123', statusId },
    })
    const createMockProperty = () => ({
      id: 'property-123',
      foreclosureId: 'foreclosure-123',
      propertyNumber: '123',
      destroy: jest.fn(),
    })
    it('should allow property deletion when advert is SUBMITTED', async () => {
      const foreclosure = createMockForeclosure(
        'cd3bf301-52a1-493e-8c80-a391c310c840',
      )
      const property = createMockProperty()
      foreclosureModel.findByPkOrThrow.mockResolvedValue(foreclosure as any)
      foreclosurePropertyModel.findOneOrThrow.mockResolvedValue(property as any)
      await expect(
        service.deletePropertyFromForeclosure('foreclosure-123', '123'),
      ).resolves.not.toThrow()
      expect(property.destroy).toHaveBeenCalledWith(
        expect.objectContaining({ force: true }),
      )
    })
    it('should allow property deletion when advert is IN_PROGRESS', async () => {
      const foreclosure = createMockForeclosure(
        '7ef679c4-4f66-4892-b6ad-ee05e0be4359',
      )
      const property = createMockProperty()
      foreclosureModel.findByPkOrThrow.mockResolvedValue(foreclosure as any)
      foreclosurePropertyModel.findOneOrThrow.mockResolvedValue(property as any)
      await expect(
        service.deletePropertyFromForeclosure('foreclosure-123', '123'),
      ).resolves.not.toThrow()
      expect(property.destroy).toHaveBeenCalled()
    })
    it('should throw BadRequestException when advert is PUBLISHED', async () => {
      const foreclosure = createMockForeclosure(
        'bd835a1d-0ecb-4aa4-9910-b5e60c30dced',
      )
      foreclosureModel.findByPkOrThrow.mockResolvedValue(foreclosure as any)
      await expect(
        service.deletePropertyFromForeclosure('foreclosure-123', '123'),
      ).rejects.toThrow('Cannot modify foreclosure property')
      expect(foreclosurePropertyModel.findOneOrThrow).not.toHaveBeenCalled()
    })
    it('should throw BadRequestException when advert is REJECTED', async () => {
      const foreclosure = createMockForeclosure(
        'f3a0b1c4-2d5e-4a7b-8c6f-9d1e0f3a2b8c',
      )
      foreclosureModel.findByPkOrThrow.mockResolvedValue(foreclosure as any)
      await expect(
        service.deletePropertyFromForeclosure('foreclosure-123', '123'),
      ).rejects.toThrow('Cannot modify foreclosure property')
      expect(foreclosurePropertyModel.findOneOrThrow).not.toHaveBeenCalled()
    })
    it('should throw BadRequestException when advert is WITHDRAWN', async () => {
      const foreclosure = createMockForeclosure(
        'e2f3b1c4-2d5e-4a7b-8c6f-9d1e0f3a2b8c',
      )
      foreclosureModel.findByPkOrThrow.mockResolvedValue(foreclosure as any)
      await expect(
        service.deletePropertyFromForeclosure('foreclosure-123', '123'),
      ).rejects.toThrow('Cannot modify foreclosure property')
      expect(foreclosurePropertyModel.findOneOrThrow).not.toHaveBeenCalled()
    })
    it('should fetch foreclosure with advert and statusId before deletion', async () => {
      const foreclosure = createMockForeclosure(
        'cd3bf301-52a1-493e-8c80-a391c310c840',
      )
      const property = createMockProperty()
      foreclosureModel.findByPkOrThrow.mockResolvedValue(foreclosure as any)
      foreclosurePropertyModel.findOneOrThrow.mockResolvedValue(property as any)
      await service.deletePropertyFromForeclosure('foreclosure-123', '123')
      expect(foreclosureModel.findByPkOrThrow).toHaveBeenCalledWith(
        'foreclosure-123',
        expect.objectContaining({
          include: expect.arrayContaining([
            expect.objectContaining({
              attributes: ['id', 'statusId'],
            }),
          ]),
        }),
      )
    })
  })
})
