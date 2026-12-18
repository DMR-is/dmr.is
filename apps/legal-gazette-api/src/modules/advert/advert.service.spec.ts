// ...existing code for other tests...
import { Op, Transaction } from 'sequelize'
import { Sequelize } from 'sequelize-typescript'

import { CACHE_MANAGER } from '@nestjs/cache-manager'
import { BadRequestException, NotFoundException } from '@nestjs/common'
import { EventEmitter2 } from '@nestjs/event-emitter'
import { getModelToken } from '@nestjs/sequelize'
import { Test, TestingModule } from '@nestjs/testing'

import { type Logger, LOGGER_PROVIDER } from '@dmr.is/logging'

import { AdvertModel, AdvertTemplateType } from '../../models/advert.model'
import { AdvertPublicationModel } from '../../models/advert-publication.model'
import { ApplicationModel } from '../../models/application.model'
import { CaseModel } from '../../models/case.model'
import { StatusIdEnum } from '../../models/status.model'
import { TypeIdEnum } from '../../models/type.model'
import { UserModel } from '../../models/users.model'
import { ILGNationalRegistryService } from '../national-registry/national-registry.service.interface'
import { ITypeCategoriesService } from '../type-categories/type-categories.service.interface'
import { UpdateAdvertDto } from './dto/advert.dto'
import { AdvertService } from './advert.service'
interface MockAdvert {
  id: string
  statusId: StatusIdEnum
  title: string
  content: string
  categoryId: string
  typeId: string
  assignedUserId: string | null
  fromModelToDetailed: () => unknown
  update: jest.Mock
}
const createMockAdvert = (overrides: Partial<MockAdvert> = {}): MockAdvert => {
  const advert: MockAdvert = {
    id: overrides.id || 'advert-123',
    statusId: overrides.statusId || StatusIdEnum.SUBMITTED,
    title: overrides.title || 'Test Advert',
    content: overrides.content || '<p>Test content</p>',
    categoryId: overrides.categoryId || 'category-123',
    typeId: overrides.typeId || 'type-123',
    assignedUserId: overrides.assignedUserId ?? null,
    fromModelToDetailed: jest.fn().mockReturnValue({
      id: overrides.id || 'advert-123',
      title: overrides.title || 'Test Advert',
      content: overrides.content || '<p>Test content</p>',
      statusId: overrides.statusId || StatusIdEnum.SUBMITTED,
    }),
    update: jest.fn(),
  }
  // Make update return the updated advert
  advert.update.mockImplementation((updates: Partial<MockAdvert>) => {
    Object.assign(advert, updates)
    return advert
  })
  return advert
}
const createMockUpdateDto = (
  overrides: Partial<UpdateAdvertDto> = {},
): UpdateAdvertDto => ({
  title: 'Updated Title',
  content: '<p>Updated content</p>',
  ...overrides,
})
const properties = (count: number) =>
  Array.from(
    { length: count },
    (_, i) => `<p>Heiti eignar: Eign ${i}</p>`,
  ).join('')
const createMockLogger = () => ({
  info: jest.fn(),
  warn: jest.fn(),
  error: jest.fn(),
  debug: jest.fn(),
})
// eslint-disable-next-line @typescript-eslint/no-inferrable-types
const createMockDMRUser = (nationalId: string = '1234567890') => ({
  nationalId,
  name: 'Test User',
  scope: ['@logbirtingablad.is/logbirtingabladid'],
})
// ==========================================
// C-1: Published Adverts Modification Prevention
// ==========================================
// The request's CLS transaction the editor locks on
const CLS_TRANSACTION = {
  id: 'request-transaction',
  afterCommit: jest.fn((cb: () => void) => cb()),
}
// Flip to false to simulate code running outside a request
const mockCls = { hasTransaction: true }
// Only for the CLS namespace and the `transaction` key Sequelize uses; any
// other namespace or key gets nothing, so a wrong one in advert-lock.ts fails.
jest.mock('cls-hooked', () => {
  const { CLS_NAMESPACE } = jest.requireActual('@dmr.is/constants')
  return {
    getNamespace: (name: string) =>
      name === CLS_NAMESPACE
        ? {
            get: (key: string) =>
              key === 'transaction' && mockCls.hasTransaction
                ? CLS_TRANSACTION
                : undefined,
          }
        : undefined,
  }
})

describe('updateAdvert', () => {
  let service: AdvertService
  let advertModel: any
  let typeCategoriesService: any
  let moduleRef: TestingModule
  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AdvertService,
        {
          provide: LOGGER_PROVIDER,
          useValue: {
            info: jest.fn(),
            warn: jest.fn(),
            error: jest.fn(),
            debug: jest.fn(),
          },
        },
        {
          provide: ILGNationalRegistryService,
          useValue: {
            getEntityNameByNationalId: jest
              .fn()
              .mockResolvedValue('Test Entity'),
          },
        },
        {
          provide: ITypeCategoriesService,
          useValue: { findByTypeId: jest.fn() },
        },
        {
          provide: getModelToken(AdvertModel),
          useValue: {
            withScope: jest.fn().mockReturnThis(),
            unscoped: jest.fn().mockReturnThis(),
            findByPk: jest.fn().mockResolvedValue(null),
            findByPkOrThrow: jest.fn(),
            findAll: jest.fn(),
            findOne: jest.fn(),
            count: jest.fn(),
            countByStatus: jest.fn(),
            scope: jest.fn().mockReturnThis(),
            findAndCountAll: jest.fn(),
          },
        },
        {
          provide: getModelToken(UserModel),
          useValue: {
            unscoped: jest.fn().mockReturnThis(),
            findOneOrThrow: jest.fn(),
          },
        },
        {
          provide: getModelToken(AdvertPublicationModel),
          useValue: {},
        },
        {
          provide: getModelToken(ApplicationModel),
          useValue: { create: jest.fn() },
        },
        {
          provide: getModelToken(CaseModel),
          useValue: { create: jest.fn() },
        },
        {
          provide: EventEmitter2,
          useValue: { emit: jest.fn(), emitAsync: jest.fn() },
        },
        {
          provide: Sequelize,
          useValue: {
            transaction: jest.fn().mockImplementation(async (callback) => {
              const mockTransaction = {
                commit: jest.fn(),
                rollback: jest.fn(),
                afterCommit: jest.fn((cb) => cb()),
              }
              return callback(mockTransaction)
            }),
            literal: jest.fn((sql: string) => ({ val: sql })),
          },
        },
      ],
    }).compile()
    moduleRef = module
    service = module.get<AdvertService>(AdvertService)
    advertModel = module.get(getModelToken(AdvertModel))
    typeCategoriesService = module.get(ITypeCategoriesService)
  })
  describe('when advert is PUBLISHED (C-1 Critical Issue)', () => {
    it('takes the advert row lock before reading the advert', async () => {
      const advert = createMockAdvert({ statusId: StatusIdEnum.SUBMITTED })
      advertModel.findByPkOrThrow = jest.fn().mockResolvedValue(advert)

      await service.updateAdvert('advert-123', createMockUpdateDto())

      // Locked on the request's own (CLS) transaction, no second one opened.
      expect(advertModel.unscoped).toHaveBeenCalled()
      expect(advertModel.findByPk).toHaveBeenCalledWith('advert-123', {
        attributes: ['id'],
        transaction: CLS_TRANSACTION,
        lock: Transaction.LOCK.NO_KEY_UPDATE,
      })
      expect(advertModel.findByPk.mock.invocationCallOrder[0]).toBeLessThan(
        advertModel.findByPkOrThrow.mock.invocationCallOrder[0],
      )
      expect(moduleRef.get(Sequelize).transaction).not.toHaveBeenCalled()
      expect(advert.update).toHaveBeenCalledWith(expect.any(Object))
    })

    it('should throw BadRequestException when trying to modify title of published advert', async () => {
      // Arrange: Create a published advert
      const publishedAdvert = createMockAdvert({
        statusId: StatusIdEnum.PUBLISHED,
        title: 'Original Title',
      })
      advertModel.withScope.mockReturnThis()
      advertModel.findByPkOrThrow = jest.fn().mockResolvedValue(publishedAdvert)
      const updateDto = createMockUpdateDto({ title: 'New Title' })
      // Act & Assert: Should throw BadRequestException
      await expect(
        service.updateAdvert('advert-123', updateDto),
      ).rejects.toThrow('Cannot modify advert - advert is in a terminal state')
      // Verify update was NOT called
      expect(publishedAdvert.update).not.toHaveBeenCalled()
    })
    it('should throw BadRequestException when trying to modify content of published advert', async () => {
      // Arrange
      const publishedAdvert = createMockAdvert({
        statusId: StatusIdEnum.PUBLISHED,
        content: '<p>Original content</p>',
      })
      advertModel.withScope.mockReturnThis()
      advertModel.findByPkOrThrow = jest.fn().mockResolvedValue(publishedAdvert)
      const updateDto = createMockUpdateDto({
        content: '<p>Modified content</p>',
      })
      // Act & Assert
      await expect(
        service.updateAdvert('advert-123', updateDto),
      ).rejects.toThrow('Cannot modify advert - advert is in a terminal state')
      expect(publishedAdvert.update).not.toHaveBeenCalled()
    })
    it('should throw BadRequestException when trying to modify category of published advert', async () => {
      // Arrange
      const publishedAdvert = createMockAdvert({
        statusId: StatusIdEnum.PUBLISHED,
        categoryId: 'original-category',
      })
      advertModel.withScope.mockReturnThis()
      advertModel.findByPkOrThrow = jest.fn().mockResolvedValue(publishedAdvert)
      const updateDto = createMockUpdateDto({ categoryId: 'new-category' })
      // Act & Assert
      await expect(
        service.updateAdvert('advert-123', updateDto),
      ).rejects.toThrow('Cannot modify advert - advert is in a terminal state')
      expect(publishedAdvert.update).not.toHaveBeenCalled()
    })
    it('should throw BadRequestException when trying to modify type of published advert', async () => {
      // Arrange
      const publishedAdvert = createMockAdvert({
        statusId: StatusIdEnum.PUBLISHED,
        typeId: 'original-type',
      })
      advertModel.withScope.mockReturnThis()
      advertModel.findByPkOrThrow = jest.fn().mockResolvedValue(publishedAdvert)
      const updateDto = createMockUpdateDto({ typeId: 'new-type' })
      // Act & Assert
      await expect(
        service.updateAdvert('advert-123', updateDto),
      ).rejects.toThrow('Cannot modify advert - advert is in a terminal state')
      expect(publishedAdvert.update).not.toHaveBeenCalled()
      expect(typeCategoriesService.findByTypeId).not.toHaveBeenCalled()
    })
    it('should include BadRequestException type in error', async () => {
      // Arrange
      const publishedAdvert = createMockAdvert({
        statusId: StatusIdEnum.PUBLISHED,
      })
      advertModel.withScope.mockReturnThis()
      advertModel.findByPkOrThrow = jest.fn().mockResolvedValue(publishedAdvert)
      const updateDto = createMockUpdateDto()
      // Act & Assert: Verify it's specifically a BadRequestException
      try {
        await service.updateAdvert('advert-123', updateDto)
        fail('Expected BadRequestException to be thrown')
      } catch (error) {
        expect(error).toBeInstanceOf(Error)
        expect((error as Error).name).toBe('BadRequestException')
      }
    })
  })
  describe('when advert is REJECTED', () => {
    it('should throw BadRequestException when trying to modify rejected advert', async () => {
      // Arrange
      const rejectedAdvert = createMockAdvert({
        statusId: StatusIdEnum.REJECTED,
      })
      advertModel.withScope.mockReturnThis()
      advertModel.findByPkOrThrow = jest.fn().mockResolvedValue(rejectedAdvert)
      const updateDto = createMockUpdateDto()
      // Act & Assert
      await expect(
        service.updateAdvert('advert-123', updateDto),
      ).rejects.toThrow('Cannot modify advert - advert is in a terminal state')
    })
  })
  describe('when advert is WITHDRAWN', () => {
    it('should throw BadRequestException when trying to modify withdrawn advert', async () => {
      // Arrange
      const withdrawnAdvert = createMockAdvert({
        statusId: StatusIdEnum.WITHDRAWN,
      })
      advertModel.withScope.mockReturnThis()
      advertModel.findByPkOrThrow = jest.fn().mockResolvedValue(withdrawnAdvert)
      const updateDto = createMockUpdateDto()
      // Act & Assert
      await expect(
        service.updateAdvert('advert-123', updateDto),
      ).rejects.toThrow('Cannot modify advert - advert is in a terminal state')
    })
  })
  describe('when advert is in editable status', () => {
    it('should allow modification when status is SUBMITTED', async () => {
      // Arrange
      const submittedAdvert = createMockAdvert({
        statusId: StatusIdEnum.SUBMITTED,
        title: 'Original Title',
      })
      advertModel.withScope.mockReturnThis()
      advertModel.findByPkOrThrow = jest.fn().mockResolvedValue(submittedAdvert)
      const updateDto = createMockUpdateDto({ title: 'Updated Title' })
      // Act
      const result = await service.updateAdvert('advert-123', updateDto)
      // Assert
      expect(submittedAdvert.update).toHaveBeenCalledWith(
        expect.objectContaining({
          title: 'Updated Title',
        }),
      )
      expect(result).toBeDefined()
    })
    it('should allow modification when status is IN_PROGRESS', async () => {
      // Arrange
      const inProgressAdvert = createMockAdvert({
        statusId: StatusIdEnum.IN_PROGRESS,
      })
      advertModel.withScope.mockReturnThis()
      advertModel.findByPkOrThrow = jest
        .fn()
        .mockResolvedValue(inProgressAdvert)
      const updateDto = createMockUpdateDto({ title: 'Updated Title' })
      // Act
      const result = await service.updateAdvert('advert-123', updateDto)
      // Assert
      expect(inProgressAdvert.update).toHaveBeenCalled()
      expect(result).toBeDefined()
    })
    it('should allow modification when status is READY_FOR_PUBLICATION', async () => {
      // Arrange
      const readyAdvert = createMockAdvert({
        statusId: StatusIdEnum.READY_FOR_PUBLICATION,
      })
      advertModel.withScope.mockReturnThis()
      advertModel.findByPkOrThrow = jest.fn().mockResolvedValue(readyAdvert)
      const updateDto = createMockUpdateDto({
        content: '<p>Updated content</p>',
      })
      // Act
      const result = await service.updateAdvert('advert-123', updateDto)
      // Assert
      expect(readyAdvert.update).toHaveBeenCalledWith(
        expect.objectContaining({
          content: '<p>Updated content</p>',
        }),
      )
      expect(result).toBeDefined()
    })
  })
  describe('field updates when allowed', () => {
    beforeEach(() => {
      const editableAdvert = createMockAdvert({
        statusId: StatusIdEnum.SUBMITTED,
      })
      advertModel.withScope.mockReturnThis()
      advertModel.findByPkOrThrow = jest.fn().mockResolvedValue(editableAdvert)
    })
    it('should update typeId and fetch corresponding category', async () => {
      // Arrange
      const updateDto = createMockUpdateDto({ typeId: 'new-type-id' })
      typeCategoriesService.findByTypeId.mockResolvedValue({
        type: {
          id: 'new-type-id',
          title: 'Test Type',
          slug: 'test-type',
          categories: [
            {
              id: 'derived-category-id',
              title: 'Test Category',
              slug: 'test-cat',
            },
          ],
        },
      })
      // Act
      await service.updateAdvert('advert-123', updateDto)
      // Assert
      expect(typeCategoriesService.findByTypeId).toHaveBeenCalledWith(
        'new-type-id',
      )
      const advert = await advertModel.findByPkOrThrow('advert-123')
      expect(advert.update).toHaveBeenCalledWith(
        expect.objectContaining({
          typeId: 'new-type-id',
          categoryId: 'derived-category-id',
        }),
      )
    })
    it('should update caption when provided', async () => {
      // Arrange
      const updateDto = createMockUpdateDto({ caption: 'New Caption' })
      // Act
      await service.updateAdvert('advert-123', updateDto)
      // Assert
      const advert = await advertModel.findByPkOrThrow('advert-123')
      expect(advert.update).toHaveBeenCalledWith(
        expect.objectContaining({
          caption: 'New Caption',
        }),
      )
    })
    it('should sanitize edited content like a new submission', async () => {
      const updateDto = createMockUpdateDto({
        content:
          '<p onclick="alert(1)"><span style="color: red">Texti</span><script>alert(1)</script></p>',
      })

      await service.updateAdvert('advert-123', updateDto)

      const advert = await advertModel.findByPkOrThrow('advert-123')
      expect(advert.update).toHaveBeenCalledWith(
        expect.objectContaining({ content: '<p>Texti</p>' }),
      )
    })

    it('should store content that is already clean unchanged', async () => {
      // As createAdvert stores it, and as the editor writes tables and lists.
      const content =
        '<p style="text-align:center">Fyrirsögn</p>' +
        '<table class="layout layout--list"><tbody><tr>' +
        '<td style="text-align:right;vertical-align:top" colspan="2"><strong>1.</strong> liður</td>' +
        '</tr></tbody></table>' +
        '<ol start="7"><li><a href="https://island.is">Tengill</a></li></ol>'

      await service.updateAdvert('advert-123', createMockUpdateDto({ content }))

      const advert = await advertModel.findByPkOrThrow('advert-123')
      expect(advert.update).toHaveBeenCalledWith(
        expect.objectContaining({ content }),
      )
    })

    it('should leave stored content alone when the update has none', async () => {
      // Sequelize's update skips attributes that are undefined.
      await service.updateAdvert(
        'advert-123',
        createMockUpdateDto({ content: undefined }),
      )

      const advert = await advertModel.findByPkOrThrow('advert-123')
      expect(advert.update).toHaveBeenCalledWith(
        expect.objectContaining({ content: undefined }),
      )
    })
  })
  describe('fee quantity', () => {
    const givenAdvert = (overrides: Record<string, unknown> = {}) => {
      const advert = Object.assign(
        createMockAdvert({
          statusId: StatusIdEnum.SUBMITTED,
          typeId: TypeIdEnum.FORECLOSURE.toLowerCase(),
          content: properties(2),
        }),
        overrides,
      )
      advertModel.withScope.mockReturnThis()
      advertModel.findByPkOrThrow = jest.fn().mockResolvedValue(advert)
      return advert
    }

    it('keeps the quantity of an advert that has already been charged', async () => {
      // Publication A is billed on publish; later versions keep it editable.
      const advert = givenAdvert({ transactionId: 'transaction-1' })

      await service.updateAdvert(
        'advert-123',
        createMockUpdateDto({ content: properties(16) }),
      )

      expect(advert.update).toHaveBeenCalledWith(
        expect.objectContaining({ feeQuantity: undefined }),
      )
    })

    it("refuses an explicit change to a charged advert's quantity", async () => {
      const advert = givenAdvert({
        transactionId: 'transaction-1',
        feeQuantity: 2,
      })

      await expect(
        service.updateAdvert(
          'advert-123',
          createMockUpdateDto({ feeQuantity: 5 }),
        ),
      ).rejects.toThrow('gjaldfærð')
      expect(advert.update).not.toHaveBeenCalled()
    })

    it("accepts a charged advert's unchanged quantity", async () => {
      const advert = givenAdvert({
        legacyId: 'legacy-1',
        feeQuantity: 2,
      })

      await service.updateAdvert(
        'advert-123',
        createMockUpdateDto({ feeQuantity: 2 }),
      )

      expect(advert.update).toHaveBeenCalledWith(
        expect.objectContaining({ feeQuantity: undefined }),
      )
    })

    it("restores a template foreclosure's count from its properties when moved back", async () => {
      const advert = givenAdvert({
        templateType: AdvertTemplateType.FORECLOSURE,
        typeId: 'type-other',
        content: null,
        feeQuantity: null,
        foreclosure: { properties: [{}, {}, {}, {}] },
      })
      typeCategoriesService.findByTypeId.mockResolvedValue({
        type: {
          id: TypeIdEnum.FORECLOSURE,
          title: 'Nauðungarsala',
          slug: 'naudungarsala',
          categories: [{ id: 'category-123', title: 'Flokkur', slug: 'f' }],
        },
      })

      await service.updateAdvert(
        'advert-123',
        createMockUpdateDto({ typeId: TypeIdEnum.FORECLOSURE }),
      )

      expect(advert.update).toHaveBeenCalledWith(
        expect.objectContaining({ feeQuantity: 4 }),
      )
    })

    it('clears a template foreclosure retyped to another type', async () => {
      const advert = givenAdvert({
        templateType: AdvertTemplateType.FORECLOSURE,
        content: null,
      })
      typeCategoriesService.findByTypeId.mockResolvedValue({
        type: {
          id: 'type-other',
          title: 'Annað',
          slug: 'annad',
          categories: [{ id: 'category-123', title: 'Flokkur', slug: 'f' }],
        },
      })

      await service.updateAdvert(
        'advert-123',
        createMockUpdateDto({ typeId: 'type-other' }),
      )

      expect(advert.update).toHaveBeenCalledWith(
        expect.objectContaining({ feeQuantity: null }),
      )
    })

    it('warns when an edit leaves a foreclosure with no properties', async () => {
      givenAdvert()
      const logger = moduleRef.get(LOGGER_PROVIDER)

      await service.updateAdvert(
        'advert-123',
        createMockUpdateDto({ content: '<p>Engin eign</p>' }),
      )

      expect(logger.warn).toHaveBeenCalledWith(
        expect.stringContaining('zero items'),
        expect.objectContaining({ advertId: 'advert-123' }),
      )
    })

    it('re-derives the quantity when a foreclosure is edited', async () => {
      const advert = givenAdvert()

      await service.updateAdvert(
        'advert-123',
        createMockUpdateDto({ content: properties(16) }),
      )

      expect(advert.update).toHaveBeenCalledWith(
        expect.objectContaining({ feeQuantity: 16 }),
      )
    })

    it('derives the quantity from the content as it is stored', async () => {
      const advert = givenAdvert()

      await service.updateAdvert(
        'advert-123',
        createMockUpdateDto({
          content: `${properties(2)}<style>Heiti eignar: falin</style>`,
        }),
      )

      expect(advert.update).toHaveBeenCalledWith(
        expect.objectContaining({ content: properties(2), feeQuantity: 2 }),
      )
    })

    it('keeps an explicit quantity from the editor', async () => {
      const advert = givenAdvert()

      await service.updateAdvert(
        'advert-123',
        createMockUpdateDto({ content: properties(16), feeQuantity: 3 }),
      )

      expect(advert.update).toHaveBeenCalledWith(
        expect.objectContaining({ feeQuantity: 3 }),
      )
    })

    it('clears the quantity when a foreclosure becomes another type', async () => {
      const advert = givenAdvert()
      typeCategoriesService.findByTypeId.mockResolvedValue({
        type: {
          id: 'type-other',
          title: 'Annað',
          slug: 'annad',
          categories: [{ id: 'category-123', title: 'Flokkur', slug: 'f' }],
        },
      })

      await service.updateAdvert(
        'advert-123',
        createMockUpdateDto({ typeId: 'type-other' }),
      )

      expect(advert.update).toHaveBeenCalledWith(
        expect.objectContaining({ feeQuantity: null }),
      )
    })

    it('never re-derives a template foreclosure from its content', async () => {
      const advert = givenAdvert({
        templateType: AdvertTemplateType.FORECLOSURE,
        content: null,
      })

      await service.updateAdvert(
        'advert-123',
        createMockUpdateDto({ content: '' }),
      )

      expect(advert.update).toHaveBeenCalledWith(
        expect.objectContaining({ feeQuantity: undefined }),
      )
    })
  })
  // A type is assignable to several categories, so a type change must not
  // silently re-derive the category and discard the editor's choice.
  describe('category resolution', () => {
    const typeWithTwoCategories = {
      id: 'new-type-id',
      title: 'Fyrirkall',
      slug: 'fyrirkall',
      categories: [
        { id: 'askoranir-id', title: 'Áskoranir', slug: 'askoranir' },
        {
          id: 'fyrirkoll-id',
          title: 'Fyrirköll og ákærur',
          slug: 'fyrirkoll-og-akaerur',
        },
      ],
    }
    let editableAdvert: MockAdvert
    beforeEach(() => {
      editableAdvert = createMockAdvert({
        statusId: StatusIdEnum.SUBMITTED,
        typeId: 'current-type-id',
        categoryId: 'askoranir-id',
      })
      advertModel.withScope.mockReturnThis()
      advertModel.findByPkOrThrow = jest.fn().mockResolvedValue(editableAdvert)
    })
    it('should keep the supplied categoryId when type and category are both given', async () => {
      typeCategoriesService.findByTypeId.mockResolvedValue({
        type: typeWithTwoCategories,
      })
      await service.updateAdvert(
        'advert-123',
        createMockUpdateDto({
          typeId: 'new-type-id',
          categoryId: 'fyrirkoll-id',
        }),
      )
      expect(editableAdvert.update).toHaveBeenCalledWith(
        expect.objectContaining({
          typeId: 'new-type-id',
          categoryId: 'fyrirkoll-id',
        }),
      )
    })
    it('should throw when the supplied categoryId is not assignable to the type', async () => {
      typeCategoriesService.findByTypeId.mockResolvedValue({
        type: typeWithTwoCategories,
      })
      await expect(
        service.updateAdvert(
          'advert-123',
          createMockUpdateDto({
            typeId: 'new-type-id',
            categoryId: 'unrelated-category-id',
          }),
        ),
      ).rejects.toThrow('Flokkurinn er ekki gildur fyrir tegundina "Fyrirkall"')
      expect(editableAdvert.update).not.toHaveBeenCalled()
    })
    it('should validate a category-only change against the current type', async () => {
      typeCategoriesService.findByTypeId.mockResolvedValue({
        type: typeWithTwoCategories,
      })
      await service.updateAdvert(
        'advert-123',
        createMockUpdateDto({ categoryId: 'fyrirkoll-id' }),
      )
      expect(typeCategoriesService.findByTypeId).toHaveBeenCalledWith(
        'current-type-id',
      )
      expect(editableAdvert.update).toHaveBeenCalledWith(
        expect.objectContaining({ categoryId: 'fyrirkoll-id' }),
      )
    })
    it('should leave the category untouched on a type-only change when it is still assignable', async () => {
      typeCategoriesService.findByTypeId.mockResolvedValue({
        type: typeWithTwoCategories,
      })
      await service.updateAdvert(
        'advert-123',
        createMockUpdateDto({ typeId: 'new-type-id' }),
      )
      expect(editableAdvert.update).toHaveBeenCalledWith(
        expect.objectContaining({
          typeId: 'new-type-id',
          categoryId: undefined,
        }),
      )
      // No fallback derivation needed, so no second (filtered) lookup.
      expect(typeCategoriesService.findByTypeId).toHaveBeenCalledTimes(1)
    })
    it('should derive an assignable category on a type-only change when the current one is invalid', async () => {
      editableAdvert.categoryId = 'stale-category-id'
      typeCategoriesService.findByTypeId
        .mockResolvedValueOnce({ type: typeWithTwoCategories })
        .mockResolvedValueOnce({
          type: {
            ...typeWithTwoCategories,
            categories: [typeWithTwoCategories.categories[1]],
          },
        })
      await service.updateAdvert(
        'advert-123',
        createMockUpdateDto({ typeId: 'new-type-id' }),
      )
      expect(typeCategoriesService.findByTypeId).toHaveBeenNthCalledWith(
        2,
        'new-type-id',
        { excludeUnassignable: true },
      )
      expect(editableAdvert.update).toHaveBeenCalledWith(
        expect.objectContaining({ categoryId: 'fyrirkoll-id' }),
      )
    })
    it('should throw when the new type has no assignable category', async () => {
      editableAdvert.categoryId = 'stale-category-id'
      typeCategoriesService.findByTypeId
        .mockResolvedValueOnce({ type: typeWithTwoCategories })
        .mockResolvedValueOnce({
          type: { ...typeWithTwoCategories, categories: [] },
        })
      await expect(
        service.updateAdvert(
          'advert-123',
          createMockUpdateDto({ typeId: 'new-type-id' }),
        ),
      ).rejects.toThrow('Tegundin "Fyrirkall" hefur engan gildan flokk')
      expect(editableAdvert.update).not.toHaveBeenCalled()
    })
    it('should not look up categories when neither type nor category changes', async () => {
      await service.updateAdvert(
        'advert-123',
        createMockUpdateDto({ title: 'Only the title' }),
      )
      expect(typeCategoriesService.findByTypeId).not.toHaveBeenCalled()
      expect(editableAdvert.update).toHaveBeenCalledWith(
        expect.objectContaining({ categoryId: undefined }),
      )
    })
  })
})

describe('createAdvert', () => {
  let service: AdvertService
  let create: jest.Mock

  beforeEach(async () => {
    create = jest.fn().mockResolvedValue({
      id: 'advert-123',
      reload: jest.fn(),
      fromModelToDetailed: jest.fn(),
    })
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AdvertService,
        { provide: LOGGER_PROVIDER, useValue: createMockLogger() },
        { provide: ILGNationalRegistryService, useValue: {} },
        { provide: ITypeCategoriesService, useValue: {} },
        {
          provide: getModelToken(AdvertModel),
          useValue: { scope: jest.fn().mockReturnValue({ create }) },
        },
        { provide: getModelToken(UserModel), useValue: {} },
        {
          provide: getModelToken(AdvertPublicationModel),
          useValue: { bulkCreate: jest.fn() },
        },
        { provide: getModelToken(ApplicationModel), useValue: {} },
        { provide: getModelToken(CaseModel), useValue: {} },
        { provide: EventEmitter2, useValue: { emitAsync: jest.fn() } },
        { provide: Sequelize, useValue: {} },
      ],
    }).compile()
    service = module.get<AdvertService>(AdvertService)
  })

  const createWith = (content?: string) =>
    service.createAdvert({
      typeId: 'type-123',
      categoryId: 'category-123',
      title: 'Test Advert',
      content,
      createdBy: 'Test User',
      createdByNationalId: '1234567890',
      scheduledAt: ['2026-12-01'],
    } as unknown as Parameters<AdvertService['createAdvert']>[0])

  it('should sanitize the content of a new submission', async () => {
    await createWith(
      '<p><span style="color: red">Texti</span><img src=x onerror="alert(1)"></p>',
    )

    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({ content: '<p>Texti</p>' }),
      expect.anything(),
    )
  })

  it('should leave missing content missing', async () => {
    await createWith(undefined)

    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({ content: undefined }),
      expect.anything(),
    )
  })

  describe('fee quantity', () => {
    const createAs = (typeId: string, content: string, feeQuantity?: number) =>
      service.createAdvert({
        typeId,
        categoryId: 'category-123',
        title: 'Nauðungarsölur',
        content,
        feeQuantity,
        createdBy: 'Test User',
        createdByNationalId: '1234567890',
        scheduledAt: ['2026-12-01'],
      } as unknown as Parameters<AdvertService['createAdvert']>[0])

    it('derives one unit per property for a foreclosure with a lower-cased type id', async () => {
      await createAs(TypeIdEnum.FORECLOSURE.toLowerCase(), properties(16))

      expect(create).toHaveBeenCalledWith(
        expect.objectContaining({ feeQuantity: 16 }),
        expect.anything(),
      )
    })

    it('keeps an explicit quantity from the caller', async () => {
      await createAs(TypeIdEnum.FORECLOSURE, properties(2), 5)

      expect(create).toHaveBeenCalledWith(
        expect.objectContaining({ feeQuantity: 5 }),
        expect.anything(),
      )
    })

    it('leaves other types without a quantity', async () => {
      await createAs('type-123', properties(3))

      expect(create).toHaveBeenCalledWith(
        expect.objectContaining({ feeQuantity: undefined }),
        expect.anything(),
      )
    })
  })
})

describe('getAdverts', () => {
  let service: AdvertService
  let advertModel: any
  const mockAdverts = [
    {
      id: 'advert-1',
      title: 'Innköllun þrotabús',
      content: '<p>Þrotabú content</p>',
      createdByNationalId: '1234567890',
      publicationNumber: '123/2024',
      fromModel: jest.fn().mockReturnValue({
        id: 'advert-1',
        title: 'Innköllun þrotabús',
      }),
    },
    {
      id: 'advert-2',
      title: 'Skipti dánarbús',
      content: '<p>Dánarbú content</p>',
      createdByNationalId: '0987654321',
      publicationNumber: '456/2024',
      fromModel: jest.fn().mockReturnValue({
        id: 'advert-2',
        title: 'Skipti dánarbús',
      }),
    },
  ]
  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AdvertService,
        {
          provide: getModelToken(AdvertModel),
          useValue: {
            scope: jest.fn().mockReturnThis(),
            findAndCountAll: jest.fn(),
            unscoped: jest.fn().mockReturnThis(),
            findByPkOrThrow: jest.fn(),
            findAll: jest.fn(),
            findOne: jest.fn(),
            count: jest.fn(),
            countByStatus: jest.fn(),
          },
        },
        {
          provide: getModelToken(AdvertPublicationModel),
          useValue: {
            count: jest.fn(),
          },
        },
        {
          provide: CACHE_MANAGER,
          useValue: {
            get: jest.fn(),
            set: jest.fn(),
          },
        },
        {
          provide: LOGGER_PROVIDER,
          useValue: {
            info: jest.fn(),
            error: jest.fn(),
          },
        },
        {
          provide: ILGNationalRegistryService,
          useValue: {},
        },
        {
          provide: ITypeCategoriesService,
          useValue: {},
        },
        {
          provide: getModelToken(UserModel),
          useValue: {},
        },
        {
          provide: getModelToken(ApplicationModel),
          useValue: {},
        },
        {
          provide: getModelToken(CaseModel),
          useValue: {},
        },
        {
          provide: EventEmitter2,
          useValue: { emit: jest.fn(), emitAsync: jest.fn() },
        },
        {
          provide: Sequelize,
          useValue: {
            transaction: jest.fn().mockImplementation(async (callback) => {
              const mockTransaction = {
                commit: jest.fn(),
                rollback: jest.fn(),
                afterCommit: jest.fn((cb) => cb()),
              }
              return callback(mockTransaction)
            }),
            literal: jest.fn((sql: string) => ({ val: sql })),
          },
        },
      ],
    }).compile()
    service = module.get<AdvertService>(AdvertService)
    advertModel = module.get(getModelToken(AdvertModel))
    advertModel.scope = jest.fn().mockReturnThis()
    advertModel.findAndCountAll = jest.fn().mockResolvedValue({
      rows: mockAdverts,
      count: mockAdverts.length,
    })
  })
  describe('search by publication number', () => {
    it('should search by exact publication number when format matches', async () => {
      // Arrange
      const query = {
        page: 1,
        pageSize: 10,
        search: '123/2024',
      }
      // Act
      await service.getAdverts(query as any)
      // Assert
      expect(advertModel.findAndCountAll).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            publicationNumber: '123/2024',
          }),
        }),
      )
    })
    it('should NOT use publication number search for invalid format', async () => {
      // Arrange
      const query = {
        page: 1,
        pageSize: 10,
        search: '123/24', // Invalid year format
      }
      // Act
      await service.getAdverts(query as any)
      // Assert - Should use text search instead
      const callArgs = (advertModel.findAndCountAll as jest.Mock).mock
        .calls[0][0]
      expect(callArgs.where).not.toHaveProperty('publicationNumber')
    })
  })
  describe('text search', () => {
    it('should search across multiple fields for single word', async () => {
      // Arrange
      const query = {
        page: 1,
        pageSize: 10,
        search: 'þrotabú',
      }
      // Act
      await service.getAdverts(query as any)
      // Assert
      const callArgs = (advertModel.findAndCountAll as jest.Mock).mock
        .calls[0][0]
      const whereConditions = callArgs.where
      // Should have Op.and with one condition
      expect(whereConditions[Op.and]).toBeDefined()
      const andConditions = whereConditions[Op.and]
      expect(andConditions).toHaveLength(1)
      // The condition should have Op.or for multiple fields
      const orCondition = andConditions[0]
      expect(orCondition[Op.or]).toBeDefined()
      const orFields = orCondition[Op.or]
      // Should search in 5 fields
      expect(orFields).toHaveLength(5)
    })
    it('should use AND logic for multi-word search', async () => {
      // Arrange
      const query = {
        page: 1,
        pageSize: 10,
        search: 'Jón Jónsson þrotabú',
      }
      // Act
      await service.getAdverts(query as any)
      // Assert
      const callArgs = (advertModel.findAndCountAll as jest.Mock).mock
        .calls[0][0]
      const whereConditions = callArgs.where
      // Should have Op.and with 3 conditions (one per word)
      expect(whereConditions[Op.and]).toBeDefined()
      const andConditions = whereConditions[Op.and]
      expect(andConditions).toHaveLength(3)
      // Each word should have its own OR conditions across fields
      andConditions.forEach((condition: any) => {
        expect(condition[Op.or]).toBeDefined()
        expect(condition[Op.or]).toHaveLength(5)
      })
    })
    it('should filter out empty strings from multi-word search', async () => {
      // Arrange
      const query = {
        page: 1,
        pageSize: 10,
        search: '  Jón   Jónsson  ', // Extra spaces
      }
      // Act
      await service.getAdverts(query as any)
      // Assert
      const callArgs = (advertModel.findAndCountAll as jest.Mock).mock
        .calls[0][0]
      const whereConditions = callArgs.where
      // Should have 2 conditions (ignoring empty strings from spaces)
      expect(whereConditions[Op.and]).toBeDefined()
      const andConditions = whereConditions[Op.and]
      expect(andConditions).toHaveLength(2)
    })
    it('should search in title field', async () => {
      // Arrange
      const query = {
        page: 1,
        pageSize: 10,
        search: 'test',
      }
      // Act
      await service.getAdverts(query as any)
      // Assert
      const callArgs = (advertModel.findAndCountAll as jest.Mock).mock
        .calls[0][0]
      const orCondition = callArgs.where[Op.and][0][Op.or]
      expect(
        orCondition.some((field: any) =>
          Object.prototype.hasOwnProperty.call(field, 'title'),
        ),
      ).toBe(true)
    })
    it('should search in content field', async () => {
      // Arrange
      const query = {
        page: 1,
        pageSize: 10,
        search: 'test',
      }
      // Act
      await service.getAdverts(query as any)
      // Assert
      const callArgs = (advertModel.findAndCountAll as jest.Mock).mock
        .calls[0][0]
      const orCondition = callArgs.where[Op.and][0][Op.or]
      expect(
        orCondition.some((field: any) =>
          Object.prototype.hasOwnProperty.call(field, 'content'),
        ),
      ).toBe(true)
    })
    it('should search in caption field', async () => {
      // Arrange
      const query = {
        page: 1,
        pageSize: 10,
        search: 'test',
      }
      // Act
      await service.getAdverts(query as any)
      // Assert
      const callArgs = (advertModel.findAndCountAll as jest.Mock).mock
        .calls[0][0]
      const orCondition = callArgs.where[Op.and][0][Op.or]
      expect(
        orCondition.some((field: any) =>
          Object.prototype.hasOwnProperty.call(field, 'caption'),
        ),
      ).toBe(true)
    })
    it('should search in additionalText field', async () => {
      // Arrange
      const query = {
        page: 1,
        pageSize: 10,
        search: 'test',
      }
      // Act
      await service.getAdverts(query as any)
      // Assert
      const callArgs = (advertModel.findAndCountAll as jest.Mock).mock
        .calls[0][0]
      const orCondition = callArgs.where[Op.and][0][Op.or]
      expect(
        orCondition.some((field: any) =>
          Object.prototype.hasOwnProperty.call(field, 'additionalText'),
        ),
      ).toBe(true)
    })
    it('should search in createdBy field', async () => {
      // Arrange
      const query = {
        page: 1,
        pageSize: 10,
        search: 'test',
      }
      // Act
      await service.getAdverts(query as any)
      // Assert
      const callArgs = (advertModel.findAndCountAll as jest.Mock).mock
        .calls[0][0]
      const orCondition = callArgs.where[Op.and][0][Op.or]
      expect(
        orCondition.some((field: any) =>
          Object.prototype.hasOwnProperty.call(field, 'createdBy'),
        ),
      ).toBe(true)
    })
  })
  describe('combined filters with search', () => {
    it('should combine search with typeId filter', async () => {
      // Arrange
      const query = {
        page: 1,
        pageSize: 10,
        search: 'þrotabú',
        typeId: ['type-1', 'type-2'],
      }
      // Act
      await service.getAdverts(query as any)
      // Assert
      const callArgs = (advertModel.findAndCountAll as jest.Mock).mock
        .calls[0][0]
      expect(callArgs.where).toHaveProperty('typeId')
      expect(callArgs.where[Op.and]).toBeDefined()
    })
    it('should combine search with statusId filter', async () => {
      // Arrange
      const query = {
        page: 1,
        pageSize: 10,
        search: '1234567890',
        statusId: [StatusIdEnum.PUBLISHED],
      }
      // Act
      await service.getAdverts(query as any)
      // Assert
      const callArgs = (advertModel.findAndCountAll as jest.Mock).mock
        .calls[0][0]
      expect(callArgs.where).toHaveProperty('statusId')
      expect(callArgs.where).toHaveProperty('createdByNationalId')
    })
    it('should combine search with date filters', async () => {
      // Arrange
      const query = {
        page: 1,
        pageSize: 10,
        search: '123/2024',
        dateFrom: new Date('2024-01-01'),
        dateTo: new Date('2024-12-31'),
      }
      // Act
      await service.getAdverts(query as any)
      // Assert
      const callArgs = (advertModel.findAndCountAll as jest.Mock).mock
        .calls[0][0]
      expect(callArgs.where).toHaveProperty('createdAt')
      expect(callArgs.where).toHaveProperty('publicationNumber')
    })
  })
  describe('no search term', () => {
    it('should not add search conditions when search is empty', async () => {
      // Arrange
      const query = {
        page: 1,
        pageSize: 10,
        search: '',
      }
      // Act
      await service.getAdverts(query as any)
      // Assert
      const callArgs = (advertModel.findAndCountAll as jest.Mock).mock
        .calls[0][0]
      expect(callArgs.where[Op.and]).toBeUndefined()
      expect(callArgs.where).not.toHaveProperty('createdByNationalId')
      expect(callArgs.where).not.toHaveProperty('publicationNumber')
    })
    it('should not add search conditions when search is undefined', async () => {
      // Arrange
      const query = {
        page: 1,
        pageSize: 10,
      }
      // Act
      await service.getAdverts(query as any)
      // Assert
      const callArgs = (advertModel.findAndCountAll as jest.Mock).mock
        .calls[0][0]
      expect(callArgs.where[Op.and]).toBeUndefined()
      expect(callArgs.where).not.toHaveProperty('createdByNationalId')
      expect(callArgs.where).not.toHaveProperty('publicationNumber')
    })
  })
  describe('pagination and results', () => {
    it('should return paginated results with correct structure', async () => {
      // Arrange
      const query = {
        page: 1,
        pageSize: 10,
        search: 'þrotabú',
      }
      // Act
      const result = await service.getAdverts(query as any)
      // Assert
      expect(result).toHaveProperty('adverts')
      expect(result).toHaveProperty('paging')
      expect(result.adverts).toHaveLength(2)
      expect(result.paging).toHaveProperty('page', 1)
      expect(result.paging).toHaveProperty('pageSize', 10)
    })
    it('should apply limit and offset correctly', async () => {
      // Arrange
      const query = {
        page: 2,
        pageSize: 5,
        search: 'test',
      }
      // Act
      await service.getAdverts(query as any)
      // Assert
      expect(advertModel.findAndCountAll).toHaveBeenCalledWith(
        expect.objectContaining({
          limit: 5,
          offset: 5,
        }),
      )
    })
  })
  describe('sorting', () => {
    it('should sort by createdAt when sortBy is not specified', async () => {
      // Arrange
      const query = {
        page: 1,
        pageSize: 10,
      }
      // Act
      await service.getAdverts(query as any)
      // Assert
      const callArgs = (advertModel.findAndCountAll as jest.Mock).mock
        .calls[0][0]
      expect(callArgs.order).toEqual([['createdAt', 'desc']])
    })
    it('should sort by createdAt when sortBy is explicitly set to createdAt', async () => {
      // Arrange
      const query = {
        page: 1,
        pageSize: 10,
        sortBy: 'createdAt',
        direction: 'asc',
      }
      // Act
      await service.getAdverts(query as any)
      // Assert
      const callArgs = (advertModel.findAndCountAll as jest.Mock).mock
        .calls[0][0]
      expect(callArgs.order).toEqual([['createdAt', 'asc']])
    })
    it('should use SQL subquery for birting sort to prioritize next scheduled publication', async () => {
      // Arrange
      const query = {
        page: 1,
        pageSize: 10,
        sortBy: 'birting',
        direction: 'asc',
      }
      // Act
      await service.getAdverts(query as any)
      // Assert
      const callArgs = (advertModel.findAndCountAll as jest.Mock).mock
        .calls[0][0]
      const orderClause = callArgs.order[0]
      // Should use literal SQL with COALESCE for smart date selection
      expect(orderClause[0]).toHaveProperty('val')
      expect(orderClause[0].val).toContain('COALESCE')
      expect(orderClause[0].val).toContain('MIN(CASE WHEN')
      expect(orderClause[0].val).toContain('"published_at" IS NULL')
      expect(orderClause[0].val).toContain('MAX')
      expect(orderClause[1]).toBe('asc')
    })
    it('should use descending order by default for birting sort', async () => {
      // Arrange
      const query = {
        page: 1,
        pageSize: 10,
        sortBy: 'birting',
      }
      // Act
      await service.getAdverts(query as any)
      // Assert
      const callArgs = (advertModel.findAndCountAll as jest.Mock).mock
        .calls[0][0]
      const orderClause = callArgs.order[0]
      expect(orderClause[1]).toBe('desc')
    })
  })
})
// ==========================================
// getAdvertsCount - Tab-based counting with filters
// ==========================================
describe('getAdvertsCount', () => {
  let service: AdvertService
  let advertModel: any
  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AdvertService,
        {
          provide: getModelToken(AdvertModel),
          useValue: {
            unscoped: jest.fn().mockReturnThis(),
            count: jest.fn(),
            scope: jest.fn().mockReturnThis(),
            findAndCountAll: jest.fn(),
            findByPkOrThrow: jest.fn(),
            findAll: jest.fn(),
            findOne: jest.fn(),
            countByStatus: jest.fn(),
          },
        },
        {
          provide: getModelToken(AdvertPublicationModel),
          useValue: {},
        },
        {
          provide: CACHE_MANAGER,
          useValue: {
            get: jest.fn(),
            set: jest.fn(),
          },
        },
        {
          provide: LOGGER_PROVIDER,
          useValue: {
            info: jest.fn(),
            error: jest.fn(),
          },
        },
        {
          provide: ILGNationalRegistryService,
          useValue: {},
        },
        {
          provide: ITypeCategoriesService,
          useValue: {},
        },
        {
          provide: getModelToken(UserModel),
          useValue: {},
        },
        {
          provide: getModelToken(ApplicationModel),
          useValue: {},
        },
        {
          provide: getModelToken(CaseModel),
          useValue: {},
        },
        {
          provide: EventEmitter2,
          useValue: { emit: jest.fn(), emitAsync: jest.fn() },
        },
        {
          provide: Sequelize,
          useValue: {
            transaction: jest.fn().mockImplementation(async (callback) => {
              const mockTransaction = {
                commit: jest.fn(),
                rollback: jest.fn(),
                afterCommit: jest.fn((cb) => cb()),
              }
              return callback(mockTransaction)
            }),
            literal: jest.fn((sql: string) => ({ val: sql })),
          },
        },
      ],
    }).compile()
    service = module.get<AdvertService>(AdvertService)
    advertModel = module.get(getModelToken(AdvertModel))
    advertModel.unscoped = jest.fn().mockReturnThis()
    advertModel.count = jest.fn()
  })
  describe('without filters', () => {
    it('should count all tabs when no filters are provided', async () => {
      // Arrange
      advertModel.count = jest
        .fn()
        .mockResolvedValueOnce(15) // submittedTab
        .mockResolvedValueOnce(8) // readyForPublicationTab
        .mockResolvedValueOnce(42) // inPublishingTab
        .mockResolvedValueOnce(99) // finishedTab
      const query = {
        page: 1,
        pageSize: 10,
      }
      // Act
      const result = await service.getAdvertsCount(query as any)
      // Assert
      expect(result).toEqual({
        submittedTab: { count: 15 },
        readyForPublicationTab: { count: 8 },
        inPublishingTab: { count: 42 },
        finishedTab: { count: 99 },
      })
      expect(advertModel.count).toHaveBeenCalledTimes(4)
    })
    it('should count adverts in submitted tab (SUBMITTED + IN_PROGRESS)', async () => {
      // Arrange
      advertModel.count = jest.fn().mockResolvedValue(10)
      const query = {
        page: 1,
        pageSize: 10,
      }
      // Act
      await service.getAdvertsCount(query as any)
      // Assert - First call should be for submitted tab with both statuses
      const firstCall = (advertModel.count as jest.Mock).mock.calls[0][0]
      expect(firstCall.where.statusId[Op.in]).toEqual([
        StatusIdEnum.SUBMITTED,
        StatusIdEnum.IN_PROGRESS,
      ])
    })
    it('should count adverts in ready for publication tab', async () => {
      // Arrange
      advertModel.count = jest.fn().mockResolvedValue(10)
      const query = {
        page: 1,
        pageSize: 10,
      }
      // Act
      await service.getAdvertsCount(query as any)
      // Assert - Second call should be for ready for publication
      const secondCall = (advertModel.count as jest.Mock).mock.calls[1][0]
      expect(secondCall.where.statusId[Op.in]).toEqual([
        StatusIdEnum.READY_FOR_PUBLICATION,
      ])
    })
    it('should count adverts in inPublishing tab (IN_PUBLISHING)', async () => {
      // Arrange
      advertModel.count = jest.fn().mockResolvedValue(10)
      const query = {
        page: 1,
        pageSize: 10,
      }
      // Act
      await service.getAdvertsCount(query as any)
      // Assert - Third call should be for inPublishing tab with IN_PUBLISHING status
      const thirdCall = (advertModel.count as jest.Mock).mock.calls[2][0]
      expect(thirdCall.where.statusId[Op.in]).toEqual([
        StatusIdEnum.IN_PUBLISHING,
      ])
    })
  })
  describe('with statusId filter', () => {
    it('should only count submitted tab when statusId is SUBMITTED', async () => {
      // Arrange
      advertModel.count = jest.fn().mockResolvedValue(5)
      const query = {
        page: 1,
        pageSize: 10,
        statusId: [StatusIdEnum.SUBMITTED],
      }
      // Act
      const result = await service.getAdvertsCount(query as any)
      // Assert
      expect(result).toEqual({
        submittedTab: { count: 5 },
        readyForPublicationTab: { count: 0 },
        inPublishingTab: { count: 0 },
        finishedTab: { count: 5 },
      })
    })
    it('should only count submitted tab when statusId is IN_PROGRESS', async () => {
      // Arrange
      advertModel.count = jest.fn().mockResolvedValue(3)
      const query = {
        page: 1,
        pageSize: 10,
        statusId: [StatusIdEnum.IN_PROGRESS],
      }
      // Act
      const result = await service.getAdvertsCount(query as any)
      // Assert
      expect(result).toEqual({
        submittedTab: { count: 3 },
        readyForPublicationTab: { count: 0 },
        inPublishingTab: { count: 0 },
        finishedTab: { count: 3 },
      })
    })
    it('should count both SUBMITTED and IN_PROGRESS when both are in statusId', async () => {
      // Arrange
      advertModel.count = jest.fn().mockResolvedValue(12)
      const query = {
        page: 1,
        pageSize: 10,
        statusId: [StatusIdEnum.SUBMITTED, StatusIdEnum.IN_PROGRESS],
      }
      // Act
      const result = await service.getAdvertsCount(query as any)
      // Assert
      expect(result.submittedTab.count).toBe(12)
      const firstCall = (advertModel.count as jest.Mock).mock.calls[0][0]
      expect(firstCall.where.statusId[Op.in]).toEqual([
        StatusIdEnum.SUBMITTED,
        StatusIdEnum.IN_PROGRESS,
      ])
    })
    it('should only count ready for publication tab when statusId is READY_FOR_PUBLICATION', async () => {
      // Arrange
      advertModel.count = jest.fn().mockResolvedValue(7)
      const query = {
        page: 1,
        pageSize: 10,
        statusId: [StatusIdEnum.READY_FOR_PUBLICATION],
      }
      // Act
      const result = await service.getAdvertsCount(query as any)
      // Assert
      expect(result).toEqual({
        submittedTab: { count: 0 },
        readyForPublicationTab: { count: 7 },
        inPublishingTab: { count: 0 },
        finishedTab: { count: 7 },
      })
    })
    it('should only count finished tab when statusId includes PUBLISHED', async () => {
      // Arrange
      advertModel.count = jest.fn().mockResolvedValue(20)
      const query = {
        page: 1,
        pageSize: 10,
        statusId: [StatusIdEnum.PUBLISHED],
      }
      // Act
      const result = await service.getAdvertsCount(query as any)
      // Assert
      expect(result).toEqual({
        submittedTab: { count: 0 },
        readyForPublicationTab: { count: 0 },
        inPublishingTab: { count: 0 },
        finishedTab: { count: 20 },
      })
    })
    it('should count all finished statuses when multiple finished statuses provided', async () => {
      // Arrange
      advertModel.count = jest.fn().mockResolvedValue(35)
      const query = {
        page: 1,
        pageSize: 10,
        statusId: [
          StatusIdEnum.PUBLISHED,
          StatusIdEnum.REJECTED,
          StatusIdEnum.WITHDRAWN,
        ],
      }
      // Act
      const result = await service.getAdvertsCount(query as any)
      // Assert
      expect(result.finishedTab.count).toBe(35)
      const firstCall = (advertModel.count as jest.Mock).mock.calls[0][0]
      expect(firstCall.where.statusId[Op.in]).toEqual([
        StatusIdEnum.PUBLISHED,
        StatusIdEnum.REJECTED,
        StatusIdEnum.WITHDRAWN,
      ])
    })
  })
  describe('with typeId filter', () => {
    it('should apply typeId filter to all tabs', async () => {
      // Arrange
      advertModel.count = jest.fn().mockResolvedValue(5)
      const query = {
        page: 1,
        pageSize: 10,
        typeId: ['type-1', 'type-2'],
      }
      // Act
      await service.getAdvertsCount(query as any)
      // Assert - All three calls should have typeId filter
      const calls = (advertModel.count as jest.Mock).mock.calls
      calls.forEach((call) => {
        expect(call[0].where.typeId[Op.in]).toEqual(['type-1', 'type-2'])
      })
    })
  })
  describe('with categoryId filter', () => {
    it('should apply categoryId filter to all tabs', async () => {
      // Arrange
      advertModel.count = jest.fn().mockResolvedValue(5)
      const query = {
        page: 1,
        pageSize: 10,
        categoryId: ['category-1', 'category-2'],
      }
      // Act
      await service.getAdvertsCount(query as any)
      // Assert - All three calls should have categoryId filter
      const calls = (advertModel.count as jest.Mock).mock.calls
      calls.forEach((call) => {
        expect(call[0].where.categoryId[Op.in]).toEqual([
          'category-1',
          'category-2',
        ])
      })
    })
  })
  describe('with date filters', () => {
    it('should apply date range filter to all tabs', async () => {
      // Arrange
      advertModel.count = jest.fn().mockResolvedValue(5)
      const dateFrom = new Date('2024-01-01')
      const dateTo = new Date('2024-12-31')
      const query = {
        page: 1,
        pageSize: 10,
        dateFrom,
        dateTo,
      }
      // Act
      await service.getAdvertsCount(query as any)
      // Assert - All three calls should have date range filter
      const calls = (advertModel.count as jest.Mock).mock.calls
      calls.forEach((call) => {
        expect(call[0].where.createdAt[Op.between]).toEqual([dateFrom, dateTo])
      })
    })
    it('should apply dateFrom filter without dateTo', async () => {
      // Arrange
      advertModel.count = jest.fn().mockResolvedValue(5)
      const dateFrom = new Date('2024-01-01')
      const query = {
        page: 1,
        pageSize: 10,
        dateFrom,
      }
      // Act
      await service.getAdvertsCount(query as any)
      // Assert
      const calls = (advertModel.count as jest.Mock).mock.calls
      calls.forEach((call) => {
        expect(call[0].where.createdAt[Op.gte]).toEqual(dateFrom)
      })
    })
    it('should apply dateTo filter without dateFrom', async () => {
      // Arrange
      advertModel.count = jest.fn().mockResolvedValue(5)
      const dateTo = new Date('2024-12-31')
      const query = {
        page: 1,
        pageSize: 10,
        dateTo,
      }
      // Act
      await service.getAdvertsCount(query as any)
      // Assert
      const calls = (advertModel.count as jest.Mock).mock.calls
      calls.forEach((call) => {
        expect(call[0].where.createdAt[Op.lte]).toEqual(dateTo)
      })
    })
  })
  describe('with search filter', () => {
    it('should search by national ID when format matches', async () => {
      // Arrange
      advertModel.count = jest.fn().mockResolvedValue(2)
      const query = {
        page: 1,
        pageSize: 10,
        search: '123456-7890',
      }
      // Act
      await service.getAdvertsCount(query as any)
      // Assert - All tabs should search by createdByNationalId
      const calls = (advertModel.count as jest.Mock).mock.calls
      calls.forEach((call) => {
        expect(call[0].where.createdByNationalId).toBe('1234567890')
      })
    })
    it('should search by publication number when format matches', async () => {
      // Arrange
      advertModel.count = jest.fn().mockResolvedValue(1)
      const query = {
        page: 1,
        pageSize: 10,
        search: '123/2024',
      }
      // Act
      await service.getAdvertsCount(query as any)
      // Assert
      const calls = (advertModel.count as jest.Mock).mock.calls
      calls.forEach((call) => {
        expect(call[0].where.publicationNumber).toBe('123/2024')
      })
    })
    it('should use full-text search for non-matching format', async () => {
      // Arrange
      advertModel.count = jest.fn().mockResolvedValue(5)
      const query = {
        page: 1,
        pageSize: 10,
        search: 'test advert',
      }
      // Act
      await service.getAdvertsCount(query as any)
      // Assert - Should have Op.and conditions for multi-word search
      const calls = (advertModel.count as jest.Mock).mock.calls
      calls.forEach((call) => {
        expect(call[0].where[Op.and]).toBeDefined()
        expect(call[0].where[Op.and]).toHaveLength(2) // 'test' and 'advert'
      })
    })
  })
  describe('with combined filters', () => {
    it('should apply all filters together', async () => {
      // Arrange
      advertModel.count = jest
        .fn()
        .mockResolvedValueOnce(3)
        .mockResolvedValueOnce(1)
        .mockResolvedValueOnce(8)
      const query = {
        page: 1,
        pageSize: 10,
        typeId: ['type-1'],
        categoryId: ['category-1'],
        search: 'test',
        dateFrom: new Date('2024-01-01'),
      }
      // Act
      const result = await service.getAdvertsCount(query as any)
      // Assert
      expect(result).toEqual({
        submittedTab: { count: 3 },
        readyForPublicationTab: { count: 1 },
        inPublishingTab: { count: 8 },
        finishedTab: { count: undefined },
      })
      // Verify all filters are applied
      const calls = (advertModel.count as jest.Mock).mock.calls
      calls.forEach((call) => {
        expect(call[0].where).toHaveProperty('typeId')
        expect(call[0].where).toHaveProperty('categoryId')
        expect(call[0].where).toHaveProperty('createdAt')
        expect(call[0].where[Op.and]).toBeDefined()
      })
    })
    it('should combine statusId filter with other filters correctly', async () => {
      // Arrange
      advertModel.count = jest.fn().mockResolvedValue(4)
      const query = {
        page: 1,
        pageSize: 10,
        statusId: [StatusIdEnum.PUBLISHED],
        typeId: ['type-1'],
        search: '123/2024',
      }
      // Act
      const result = await service.getAdvertsCount(query as any)
      // Assert
      expect(result).toEqual({
        submittedTab: { count: 0 },
        readyForPublicationTab: { count: 0 },
        inPublishingTab: { count: 0 },
        finishedTab: { count: 4 },
      })
      // Only finished tab should be counted
      expect(advertModel.count).toHaveBeenCalledTimes(1)
      const call = (advertModel.count as jest.Mock).mock.calls[0][0]
      expect(call.where.statusId[Op.in]).toEqual([StatusIdEnum.PUBLISHED])
      expect(call.where.typeId[Op.in]).toEqual(['type-1'])
      expect(call.where.publicationNumber).toBe('123/2024')
    })
  })
})

describe('status transitions', () => {
  let service: AdvertService
  let userModel: { findOneOrThrow: jest.Mock }
  let advertModel: any
  let eventEmitter: { emit: jest.Mock }
  let sequelize: { transaction: jest.Mock }

  beforeEach(async () => {
    const module = await Test.createTestingModule({
      providers: [
        AdvertService,
        { provide: LOGGER_PROVIDER, useValue: createMockLogger() },
        { provide: ILGNationalRegistryService, useValue: {} },
        { provide: ITypeCategoriesService, useValue: {} },
        {
          provide: getModelToken(AdvertModel),
          useValue: {
            unscoped: jest.fn().mockReturnThis(),
            findByPk: jest.fn().mockResolvedValue({ id: 'advert-123' }),
            findByPkOrThrow: jest.fn(),
            update: jest.fn(),
          },
        },
        {
          provide: getModelToken(UserModel),
          useValue: {
            unscoped: jest.fn().mockReturnThis(),
            findOneOrThrow: jest
              .fn()
              .mockResolvedValue({ id: 'user-123', nationalId: '1234567890' }),
          },
        },
        { provide: getModelToken(AdvertPublicationModel), useValue: {} },
        { provide: getModelToken(CaseModel), useValue: {} },
        { provide: getModelToken(ApplicationModel), useValue: {} },
        { provide: EventEmitter2, useValue: { emit: jest.fn() } },
        { provide: Sequelize, useValue: { transaction: jest.fn() } },
      ],
    }).compile()
    service = module.get(AdvertService)
    advertModel = module.get(getModelToken(AdvertModel))
    userModel = module.get(getModelToken(UserModel))
    eventEmitter = module.get(EventEmitter2)
    sequelize = module.get(Sequelize)
    CLS_TRANSACTION.afterCommit.mockReset()
    mockCls.hasTransaction = true
  })

  afterEach(() => {
    CLS_TRANSACTION.afterCommit.mockImplementation((cb: () => void) => cb())
    mockCls.hasTransaction = true
  })

  const user = createMockDMRUser('1234567890') as any

  const givenAdvert = (
    statusId: StatusIdEnum,
    assignedUserId: string | null = 'user-123',
  ) => {
    const advert = createMockAdvert({ statusId, assignedUserId })
    Object.assign(advert, { canEdit: AdvertModel.prototype.canEdit })
    advertModel.findByPkOrThrow.mockResolvedValue(advert)
    return advert
  }

  const expectLockedFirst = () => {
    expect(advertModel.findByPk).toHaveBeenCalledWith('advert-123', {
      attributes: ['id'],
      transaction: CLS_TRANSACTION,
      lock: Transaction.LOCK.NO_KEY_UPDATE,
    })
    expect(advertModel.findByPk.mock.invocationCallOrder[0]).toBeLessThan(
      advertModel.findByPkOrThrow.mock.invocationCallOrder[0],
    )
    expect(sequelize.transaction).not.toHaveBeenCalled()
  }

  it('refuses reactivation after withdrawal commits while waiting for the lock', async () => {
    const advert = givenAdvert(StatusIdEnum.REJECTED)
    sequelize.transaction.mockImplementation((run) =>
      run({ afterCommit: jest.fn() }),
    )
    let releaseLock!: () => void
    const lock = new Promise<void>((resolve) => {
      releaseLock = resolve
    })
    advertModel.findByPk.mockReturnValueOnce(
      lock.then(() => ({ id: advert.id })),
    )

    const pending = service.reactivateAdvert(advert.id, user)
    await new Promise<void>((resolve) => setImmediate(resolve))
    expect(advertModel.findByPk).toHaveBeenCalled()
    expect(userModel.findOneOrThrow).not.toHaveBeenCalled()
    expect(advertModel.findByPkOrThrow).not.toHaveBeenCalled()

    advert.statusId = StatusIdEnum.WITHDRAWN
    releaseLock()
    await expect(pending).rejects.toThrow(
      'Only rejected adverts can be reactivated',
    )
    expectLockedFirst()
    expect(advert.update).not.toHaveBeenCalled()
    expect(CLS_TRANSACTION.afterCommit).not.toHaveBeenCalled()
    expect(eventEmitter.emit).not.toHaveBeenCalled()
  })

  const {
    SUBMITTED,
    IN_PROGRESS,
    READY_FOR_PUBLICATION,
    IN_PUBLISHING,
    REJECTED,
    WITHDRAWN,
  } = StatusIdEnum
  const transitions: Array<{
    name: string
    run: () => Promise<void>
    allowed: [StatusIdEnum, StatusIdEnum][]
    error: string
    requiresAssignment?: boolean
    bulk?: boolean
    silent?: boolean
  }> = [
    {
      name: 'rejectAdvert',
      run: () => service.rejectAdvert('advert-123', user),
      allowed: [
        [SUBMITTED, REJECTED],
        [IN_PROGRESS, REJECTED],
        [READY_FOR_PUBLICATION, REJECTED],
      ],
      requiresAssignment: true,
      error: 'User is not allowed to reject this advert',
    },
    {
      name: 'reactivateAdvert',
      run: () => service.reactivateAdvert('advert-123', user),
      allowed: [[REJECTED, IN_PROGRESS]],
      requiresAssignment: true,
      error: 'Only rejected adverts can be reactivated',
    },
    {
      name: 'moveAdvertToNextStatus',
      run: () => service.moveAdvertToNextStatus('advert-123', user),
      allowed: [
        [SUBMITTED, IN_PROGRESS],
        [IN_PROGRESS, READY_FOR_PUBLICATION],
      ],
      bulk: true,
      error: 'Advert cannot be moved to next status',
    },
    {
      name: 'moveAdvertToPreviousStatus',
      run: () => service.moveAdvertToPreviousStatus('advert-123', user),
      allowed: [
        [READY_FOR_PUBLICATION, IN_PROGRESS],
        [IN_PROGRESS, SUBMITTED],
      ],
      bulk: true,
      error: 'Advert cannot be moved to previous status',
    },
    {
      name: 'markAdvertAsWithdrawn',
      run: () => service.markAdvertAsWithdrawn('advert-123'),
      allowed: [
        [SUBMITTED, WITHDRAWN],
        [IN_PROGRESS, WITHDRAWN],
        [READY_FOR_PUBLICATION, WITHDRAWN],
        [IN_PUBLISHING, WITHDRAWN],
        [REJECTED, WITHDRAWN],
        [WITHDRAWN, WITHDRAWN],
      ],
      silent: true,
      error:
        'Advert is already published and published adverts are final: it cannot be withdrawn',
    },
  ]

  const expectSilent = () => {
    expect(CLS_TRANSACTION.afterCommit).not.toHaveBeenCalled()
    expect(eventEmitter.emit).not.toHaveBeenCalled()
  }

  describe.each(transitions)(
    '$name',
    ({ run, allowed, error, requiresAssignment, bulk, silent }) => {
      const [initial] = allowed[0]
      it.each(allowed)(
        'moves %s to %s on the request transaction',
        async (from, statusId) => {
          const advert = givenAdvert(
            from,
            requiresAssignment ? 'user-123' : null,
          )
          await run()
          expectLockedFirst()
          expect(advertModel.findByPkOrThrow).toHaveBeenCalledWith(
            advert.id,
            expect.objectContaining({ transaction: CLS_TRANSACTION }),
          )
          if (requiresAssignment) {
            expect(userModel.findOneOrThrow).toHaveBeenCalledWith(
              expect.objectContaining({
                where: { nationalId: user.nationalId },
                transaction: CLS_TRANSACTION,
              }),
            )
            expect(
              advertModel.findByPk.mock.invocationCallOrder[0],
            ).toBeLessThan(userModel.findOneOrThrow.mock.invocationCallOrder[0])
          } else {
            expect(userModel.findOneOrThrow).not.toHaveBeenCalled()
          }
          const write = bulk ? advertModel.update : advert.update
          expect(write).toHaveBeenCalledTimes(1)
          expect(write).toHaveBeenCalledWith(
            { statusId },
            bulk
              ? { where: { id: advert.id }, transaction: CLS_TRANSACTION }
              : { transaction: CLS_TRANSACTION },
          )
          if (silent) return expectSilent()
          expect(eventEmitter.emit).not.toHaveBeenCalled()
          expect(CLS_TRANSACTION.afterCommit).toHaveBeenCalledTimes(1)
          CLS_TRANSACTION.afterCommit.mock.calls[0][0]()
          expect(eventEmitter.emit).toHaveBeenCalledTimes(1)
          expect(eventEmitter.emit).toHaveBeenCalledWith(
            'advert.status.changed',
            { advertId: advert.id, actorId: user.nationalId, statusId },
          )
        },
      )

      const invalid = Object.entries(StatusIdEnum).filter(
        ([, status]) => !allowed.some(([from]) => from === status),
      )
      it.each(invalid)('refuses a locked %s advert', async (_, status) => {
        // Reactivation must report an invalid status before a wrong assignee.
        const advert = givenAdvert(
          status,
          initial === REJECTED ? null : 'user-123',
        )
        await expect(run()).rejects.toMatchObject({
          message: error,
          status: 400,
        })
        expectLockedFirst()
        expect(advert.update).not.toHaveBeenCalled()
        expect(advertModel.update).not.toHaveBeenCalled()
        expectSilent()
      })

      if (requiresAssignment) {
        it.each(['other', null])(
          'refuses assignment to %s',
          async (assigned) => {
            const advert = givenAdvert(initial, assigned)
            await expect(run()).rejects.toMatchObject({
              status: 400,
              message:
                initial === REJECTED
                  ? 'User is not assigned to this advert'
                  : error,
            })
            expect(advert.update).not.toHaveBeenCalled()
            expectSilent()
          },
        )
      }

      it('requires a request transaction before reading', async () => {
        mockCls.hasTransaction = false
        await expect(run()).rejects.toThrow(/needs a transaction/)
        expect(userModel.findOneOrThrow).not.toHaveBeenCalled()
        expect(advertModel.findByPk).not.toHaveBeenCalled()
        expect(advertModel.findByPkOrThrow).not.toHaveBeenCalled()
        expectSilent()
      })

      it('preserves the throwing lookup for a missing advert', async () => {
        advertModel.findByPk.mockResolvedValue(null)
        const missing = new NotFoundException('Entity not found')
        advertModel.findByPkOrThrow.mockRejectedValue(missing)
        await expect(run()).rejects.toBe(missing)
        expectLockedFirst()
        expectSilent()
      })

      it('does not register an event if the write fails', async () => {
        const advert = givenAdvert(initial)
        const write = bulk ? advertModel.update : advert.update
        write.mockRejectedValueOnce(new Error('write failed'))
        await expect(run()).rejects.toThrow('write failed')
        expectSilent()
      })
    },
  )
})
