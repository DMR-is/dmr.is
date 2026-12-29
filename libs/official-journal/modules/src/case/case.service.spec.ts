/* eslint-disable unused-imports/no-unused-vars */
/* eslint-disable @typescript-eslint/no-unused-vars */
import { Transaction } from 'sequelize'
import { Sequelize } from 'sequelize-typescript'

import { CACHE_MANAGER } from '@nestjs/cache-manager'
import { getModelToken } from '@nestjs/sequelize'
import { Test } from '@nestjs/testing'

import { LOGGER_PROVIDER, LoggingModule } from '@dmr.is/logging'
import { CaseStatusEnum, PostApplicationBody } from '@dmr.is/shared-dto'
import { IAWSService } from '@dmr.is/shared-modules'
import { ResultWrapper } from '@dmr.is/types'

import { AdditionalPartiesService } from '../additional-parties'
import { AdvertMainTypeModel } from '../advert-type/models'
import { IApplicationService } from '../application/application.service.interface'
import { IAttachmentService } from '../attachments/attachment.service.interface'
import { ICommentServiceV2 } from '../comment/v2'
import { IExternalService } from '../external/external.service.interface'
import { IJournalService } from '../journal'
import {
  AdvertCategoryModel,
  AdvertCorrectionModel,
  AdvertDepartmentModel,
  AdvertModel,
} from '../journal/models'
import { IPdfService } from '../pdf/pdf.service.interface'
import { IPriceService } from '../price/price.service.interface'
import { IRegulationPublishService } from '../regulation-publish/regulation-publish.service.interface'
import { IRegulationsAdminService } from '../regulations-admin/regulations-admin.service.interface'
import { IReindexRunnerService } from '../search'
import { ISignatureService } from '../signature/signature.service.interface'
import { IUtilityService } from '../utility/utility.service.interface'
import { CaseCategoriesModel } from './models/case-categories.model'
import { ICaseCreateService } from './services/create/case-create.service.interface'
import { ICaseUpdateService } from './services/update/case-update.service.interface'
import { CaseService } from './case.service'
import { ICaseService } from './case.service.interface'
import {
  CaseAdditionsModel,
  CaseChannelModel,
  CaseChannelsModel,
  CaseCommunicationStatusModel,
  CaseHistoryModel,
  CaseModel,
  CasePublishedAdvertsModel,
  CaseStatusModel,
  CaseTagModel,
} from './models'
describe('CaseService', () => {
  let caseService: ICaseService
  let commentService: ICommentServiceV2
  let applicationService: IApplicationService
  let journalService: IJournalService
  let signatureService: ISignatureService
  let attachmentService: IAttachmentService
  let externalService: IExternalService
  let s3Service: IAWSService
  let caseModel: CaseModel
  let caseHistoryModel: CaseHistoryModel
  let advertModel: AdvertModel
  let advertMainTypeModel: AdvertMainTypeModel
  let categoriesModel: CaseCategoriesModel
  let advertCategoryModel: AdvertCategoryModel
  let caseCategoriesModel: CaseCategoriesModel
  let caseChannelModel: CaseChannelModel
  let caseChannelsModel: CaseChannelsModel
  let caseCreateService: ICaseCreateService
  let caseUpdateService: ICaseUpdateService
  let priceService: IPriceService
  let pdfService: IPdfService
  let sequelize: Sequelize
  let runner: IReindexRunnerService
  let utilityService: IUtilityService
  let casePublishedAdvertsModel: typeof CasePublishedAdvertsModel
  let advertCorrectionModel: typeof AdvertCorrectionModel
  let caseAdditionsModel: typeof CaseAdditionsModel
  beforeAll(async () => {
    const app = await Test.createTestingModule({
      imports: [LoggingModule],
      providers: [
        {
          provide: ICaseService,
          useClass: CaseService,
        },
        {
          provide: ICommentServiceV2,
          useClass: jest.fn(() => ({
            create: () => ({}),
          })),
        },
        {
          provide: IApplicationService,
          useClass: jest.fn(() => ({
            getApplication: () => ({}),
          })),
        },
        {
          provide: ISignatureService,
          useClass: jest.fn(() => ({})),
        },
        {
          provide: IReindexRunnerService,
          useClass: jest.fn(() => ({
            updateItemInIndex: jest.fn(),
          })),
        },
        {
          provide: IRegulationsAdminService,
          useClass: jest.fn(() => ({})),
        },
        {
          provide: IRegulationPublishService,
          useClass: jest.fn(() => ({})),
        },
        {
          provide: IUtilityService,
          useClass: jest.fn(() => ({})),
        },
        {
          provide: IJournalService,
          useClass: jest.fn(() => ({
            updateAdvert: jest.fn(),
          })),
        },
        {
          provide: IAttachmentService,
          useClass: jest.fn(() => ({})),
        },
        { provide: IExternalService, useClass: jest.fn(() => ({})) },
        {
          provide: IAWSService,
          useClass: jest.fn(() => ({})),
        },
        {
          provide: ICaseCreateService,
          useClass: jest.fn(() => ({})),
        },
        {
          provide: ICaseUpdateService,
          useClass: jest.fn(() => ({})),
        },
        {
          provide: IPdfService,
          useClass: jest.fn(() => ({})),
        },
        {
          provide: IPriceService,
          useClass: jest.fn(() => ({})),
        },
        {
          provide: AdditionalPartiesService,
          useClass: jest.fn(() => ({
            linkCasePartiesToAdvert: jest.fn(),
          })),
        },
        {
          provide: getModelToken(CaseModel),
          useClass: jest.fn(() => ({
            create: () => ({}),
            findOne: () => ({}),
            findByPk: jest.fn(),
            count: () => ({}),
          })),
        },
        {
          provide: getModelToken(CaseCategoriesModel),
          useClass: jest.fn(() => ({})),
        },
        {
          provide: getModelToken(AdvertCategoryModel),
          useClass: jest.fn(() => ({})),
        },
        {
          provide: getModelToken(CaseStatusModel),
          useClass: jest.fn(() => ({
            create: () => ({}),
          })),
        },
        {
          provide: getModelToken(AdvertModel),
          useClass: jest.fn(() => ({
            create: () => ({}),
          })),
        },
        {
          provide: getModelToken(CaseTagModel),
          useClass: jest.fn(() => ({
            create: () => ({}),
          })),
        },
        {
          provide: getModelToken(CaseCommunicationStatusModel),
          useClass: jest.fn(() => ({
            create: () => ({}),
          })),
        },
        {
          provide: getModelToken(AdvertDepartmentModel),
          useClass: jest.fn(() => ({
            create: () => ({}),
          })),
        },
        {
          provide: getModelToken(CaseChannelModel),
          useClass: jest.fn(() => ({})),
        },
        {
          provide: getModelToken(CaseChannelsModel),
          useClass: jest.fn(() => ({})),
        },
        {
          provide: getModelToken(CaseTagModel),
          useClass: jest.fn(() => ({})),
        },
        {
          provide: getModelToken(CaseCategoriesModel),
          useClass: jest.fn(() => ({})),
        },
        {
          provide: getModelToken(CasePublishedAdvertsModel),
          useClass: jest.fn(() => ({})),
        },
        {
          provide: getModelToken(AdvertCorrectionModel),
          useClass: jest.fn(() => ({})),
        },
        {
          provide: getModelToken(AdvertMainTypeModel),
          useClass: jest.fn(() => ({})),
        },
        {
          provide: getModelToken(CaseHistoryModel),
          useClass: jest.fn(() => ({})),
        },
        {
          provide: getModelToken(CaseAdditionsModel),
          useClass: jest.fn(() => ({})),
        },
        {
          provide: AdvertCategoryModel,
          useClass: jest.fn(() => ({})),
        },
        {
          provide: LOGGER_PROVIDER,
          useClass: jest.fn(() => ({
            info: jest.fn(),
            error: jest.fn(),
            warn: jest.fn(),
            debug: jest.fn(),
          })),
        },
        {
          provide: CACHE_MANAGER,
          useClass: jest.fn(() => ({
            get: jest.fn(),
            set: jest.fn(),
            del: jest.fn(),
          })),
        },
        {
          provide: Sequelize,
          useClass: jest.fn(() => ({
            transaction: () => ({}),
          })),
        },
      ],
    }).compile()
    caseService = app.get<ICaseService>(ICaseService)
    commentService = app.get<ICommentServiceV2>(ICommentServiceV2)
    applicationService = app.get<IApplicationService>(IApplicationService)
    journalService = app.get<IJournalService>(IJournalService)
    runner = app.get<IReindexRunnerService>(IReindexRunnerService)
    attachmentService = app.get<IAttachmentService>(IAttachmentService)
    externalService = app.get<IExternalService>(IExternalService)
    signatureService = app.get<ISignatureService>(ISignatureService)
    s3Service = app.get<IAWSService>(IAWSService)
    caseCreateService = app.get<ICaseCreateService>(ICaseCreateService)
    caseUpdateService = app.get<ICaseUpdateService>(ICaseUpdateService)
    advertModel = app.get<AdvertModel>(getModelToken(AdvertModel))
    advertMainTypeModel = app.get<AdvertMainTypeModel>(
      getModelToken(AdvertMainTypeModel),
    )
    caseModel = app.get<CaseModel>(getModelToken(CaseModel))
    caseCategoriesModel = app.get<CaseCategoriesModel>(
      getModelToken(CaseCategoriesModel),
    )
    caseChannelModel = app.get<CaseChannelModel>(
      getModelToken(CaseChannelModel),
    )
    caseChannelsModel = app.get<CaseChannelsModel>(
      getModelToken(CaseChannelsModel),
    )
    categoriesModel = app.get<CaseCategoriesModel>(
      getModelToken(CaseCategoriesModel),
    )
    sequelize = app.get<Sequelize>(Sequelize)
    utilityService = app.get<IUtilityService>(IUtilityService)
    caseAdditionsModel = app.get(getModelToken(CaseAdditionsModel))
    advertCorrectionModel = app.get(getModelToken(AdvertCorrectionModel))
    casePublishedAdvertsModel = app.get(
      getModelToken(CasePublishedAdvertsModel),
    )
  })
  describe('create', () => {
    const body = { applicationId: '123' } as PostApplicationBody
    // TODO: this needs fixing
    it('should create a case', async () => {
      // method should fail and a transaction rollback should happen
      jest.spyOn(caseService, 'createCase').mockImplementationOnce(() => {
        throw new Error()
      })
    })
  })

  describe('updateAdvert (correction)', () => {
    const advertId = 'advert-1'
    const activeCase = {
      id: 'case-1',
      advertId,
      advertTitle: 'Nýtt heiti auglýsingar',
      requestedPublicationDate: '2027-01-08T00:00:00.000Z',
      publishedAt: '2026-12-29T10:00:00.000Z',
      advert: {
        id: advertId,
        documentPdfUrl: 'https://cdn.test/a.pdf',
        publicationDate: new Date('2026-12-28T10:00:00.000Z'),
      },
      signature: { html: '<p>undirritun</p>' },
      department: { title: 'A deild' },
      additions: [],
      attachments: [],
    }

    let updatePublishedAdvert: jest.SpyInstance
    let updateItemInIndex: jest.SpyInstance
    let afterCommitCallbacks: Array<() => Promise<void>>
    let transaction: Transaction
    let createCorrection: jest.Mock

    const runAfterCommit = () =>
      Promise.all(afterCommitCallbacks.map((cb) => cb()))

    beforeEach(() => {
      afterCommitCallbacks = []
      // Passes `instanceof Transaction`, so the inner calls join it.
      transaction = Object.assign(Object.create(Transaction.prototype), {
        commit: jest.fn(),
        rollback: jest.fn(),
        afterCommit: (cb: () => Promise<void>) => {
          afterCommitCallbacks.push(cb)
        },
      })
      jest.spyOn(sequelize, 'transaction').mockResolvedValue(transaction)
      updateItemInIndex = jest
        .spyOn(runner, 'updateItemInIndex')
        .mockResolvedValue({ advertId, success: true })
      jest
        .spyOn(caseModel as unknown as typeof CaseModel, 'findByPk')
        .mockResolvedValue(activeCase as never)
      updatePublishedAdvert = jest
        .spyOn(journalService, 'updateAdvert')
        .mockResolvedValue(ResultWrapper.ok({ advert: {} }) as never)

      jest
        .spyOn(caseService as never, 'createPdfAndUpload')
        .mockResolvedValue(ResultWrapper.ok() as never)
      jest
        .spyOn(caseService as CaseService, 'updateAdvertByHtml')
        .mockResolvedValue(ResultWrapper.ok())
      createCorrection = jest.fn().mockResolvedValue({})
      Object.assign(advertCorrectionModel, { create: createCorrection })
      jest.spyOn(caseService as CaseService, 'postCaseCorrection')
    })

    afterEach(() => {
      jest.restoreAllMocks()
    })

    it('writes the case title to the published advert subject', async () => {
      await caseService.updateAdvert('case-1', {
        advertHtml: '<p>leiðrétt</p>',
        title: 'Leiðrétting á villu',
        description: 'Heiti lagfært',
      } as never)

      expect(updatePublishedAdvert).toHaveBeenCalledWith(
        advertId,
        expect.objectContaining({ subject: activeCase.advertTitle }),
        transaction,
      )
    })

    it('does not leak the correction title into the advert', async () => {
      await caseService.updateAdvert('case-1', {
        advertHtml: '<p>leiðrétt</p>',
        title: 'Leiðrétting á villu',
        description: 'Heiti lagfært',
      } as never)

      const [, body] = updatePublishedAdvert.mock.calls[0]
      expect(body).not.toHaveProperty('title')
      expect(body.subject).not.toBe('Leiðrétting á villu')
      expect(
        (caseService as CaseService).postCaseCorrection,
      ).toHaveBeenCalledWith(
        'case-1',
        expect.objectContaining({ title: 'Leiðrétting á villu' }),
        expect.anything(),
      )
    })

    it('stores the same text in the case, the advert and the correction', async () => {
      const text = '<p style="text-align: center;">leiðrétt</p>'

      await caseService.updateAdvert('case-1', {
        advertHtml: `<!-- drög -->${text}`,
        title: 'Leiðrétting á villu',
        description: 'Heiti lagfært',
      } as never)

      expect(caseService.updateAdvertByHtml).toHaveBeenCalledWith(
        'case-1',
        expect.objectContaining({ advertHtml: text }),
        expect.anything(),
      )
      expect(updatePublishedAdvert).toHaveBeenCalledWith(
        advertId,
        expect.objectContaining({
          documentHtml: expect.stringMatching(
            /^<p style="text-align: center;">leiðrétt<\/p><p>undirritun<\/p>.*Útgáfudagur/,
          ),
        }),
        transaction,
      )
      expect(
        (caseService as CaseService).postCaseCorrection,
      ).toHaveBeenCalledWith(
        'case-1',
        expect.objectContaining({ documentHtml: text }),
        expect.anything(),
      )
    })

    it('reindexes the advert after the correction commits', async () => {
      await caseService.updateAdvert('case-1', {
        advertHtml: '<p>leiðrétt</p>',
        title: 'Leiðrétting á villu',
        description: 'Heiti lagfært',
      } as never)

      expect(updateItemInIndex).not.toHaveBeenCalled()
      await runAfterCommit()
      expect(updateItemInIndex).toHaveBeenCalledWith(advertId)
    })

    it('does not fail the correction when reindexing throws', async () => {
      updateItemInIndex.mockRejectedValueOnce(new Error('opensearch down'))

      await caseService.updateAdvert('case-1', {
        advertHtml: '<p>leiðrétt</p>',
        title: 'Leiðrétting á villu',
        description: 'Heiti lagfært',
      } as never)

      await expect(runAfterCommit()).resolves.toBeDefined()
    })

    const correct = () =>
      caseService.updateAdvert('case-1', {
        advertHtml: '<p>leiðrétt</p>',
        title: 'Leiðrétting á villu',
        description: 'Heiti lagfært',
      } as never)

    it('keeps the day the advert was published, not the requested one', async () => {
      await correct()

      const [, body] = updatePublishedAdvert.mock.calls[0]
      expect(body.publicationDate).toEqual(new Date('2026-12-29T10:00:00.000Z'))
      expect(body.documentHtml).toContain('Útgáfudagur: 29. desember 2026')
    })

    it.each([null, ''])(
      'keeps the date of the advert when the case has none (%p)',
      async (publishedAt) => {
        jest
          .spyOn(caseModel as unknown as typeof CaseModel, 'findByPk')
          .mockResolvedValue({ ...activeCase, publishedAt } as never)

        await correct()

        const [, body] = updatePublishedAdvert.mock.calls[0]
        expect(body.publicationDate).toEqual(
          new Date('2026-12-28T10:00:00.000Z'),
        )
        expect(body.documentHtml).toContain('Útgáfudagur: 28. desember 2026')
      },
    )

    it('leaves the published adverts alone when the case has none', async () => {
      jest
        .spyOn(caseModel as unknown as typeof CaseModel, 'findByPk')
        .mockResolvedValue({
          ...activeCase,
          advertId: null,
          advert: null,
          publishedAt: null,
        } as never)

      await correct()

      expect(caseService.updateAdvertByHtml).toHaveBeenCalled()
      expect(updatePublishedAdvert).not.toHaveBeenCalled()
    })

    it('reads the case and saves all three in one transaction', async () => {
      const { result } = await correct()

      expect(result.ok).toBe(true)
      expect(sequelize.transaction).toHaveBeenCalledTimes(1)
      const reads = (caseModel as unknown as typeof CaseModel)
        .findByPk as jest.Mock
      expect(reads.mock.calls).toHaveLength(3)
      for (const [, options] of reads.mock.calls) {
        expect(options).toEqual(expect.objectContaining({ transaction }))
      }
      expect(caseService.updateAdvertByHtml).toHaveBeenCalledWith(
        'case-1',
        expect.anything(),
        transaction,
      )
      expect(updatePublishedAdvert).toHaveBeenCalledWith(
        advertId,
        expect.anything(),
        transaction,
      )
      expect(createCorrection).toHaveBeenCalledWith(
        expect.objectContaining({ advertId, title: 'Leiðrétting á villu' }),
        { transaction },
      )
      expect(transaction.commit).toHaveBeenCalledTimes(1)
    })

    it('stops and rolls back when the case cannot be saved', async () => {
      jest
        .spyOn(caseService as CaseService, 'updateAdvertByHtml')
        .mockResolvedValue(ResultWrapper.err({ code: 500, message: 'failed' }))

      const { result } = await correct()

      expect(result.ok).toBe(false)
      expect(updatePublishedAdvert).not.toHaveBeenCalled()
      expect(createCorrection).not.toHaveBeenCalled()
      expect(transaction.rollback).toHaveBeenCalledTimes(1)
      expect(transaction.commit).not.toHaveBeenCalled()
    })

    it('stops and rolls back when the published advert cannot be saved', async () => {
      updatePublishedAdvert.mockResolvedValue(
        ResultWrapper.err({ code: 500, message: 'failed' }),
      )

      const { result } = await correct()

      expect(result.ok).toBe(false)
      expect(createCorrection).not.toHaveBeenCalled()
      expect(transaction.rollback).toHaveBeenCalledTimes(1)
      expect(transaction.commit).not.toHaveBeenCalled()
    })

    it('rolls back when the correction cannot be saved', async () => {
      createCorrection.mockRejectedValue(new Error('no database'))

      const { result } = await correct()

      expect(result.ok).toBe(false)
      expect(transaction.rollback).toHaveBeenCalledTimes(1)
      expect(transaction.commit).not.toHaveBeenCalled()
      expect(updateItemInIndex).not.toHaveBeenCalled()
    })
  })

  describe('publishCases', () => {
    it('stores the appendixes in the case as they are published', async () => {
      const updateAddition = jest.fn()
      const transaction = {
        commit: jest.fn(),
        rollback: jest.fn(),
        afterCommit: jest.fn(),
      }
      jest
        .spyOn(sequelize, 'transaction')
        .mockResolvedValue(transaction as never)
      jest
        .spyOn(caseModel as unknown as typeof CaseModel, 'findByPk')
        .mockResolvedValue({
          id: 'case-1',
          html: '<p>Texti</p>',
          signature: {
            html: '<p>undirritun</p>',
            records: [{ signatureDate: '2026-03-02T00:00:00.000Z' }],
          },
          department: { slug: 'b-deild', title: 'B deild' },
          involvedParty: { id: 'party-1' },
          advertType: { slug: 'auglysing', title: 'AUGLÝSING' },
          update: jest.fn(),
        } as never)
      jest
        .spyOn(caseService as never, 'createPdfAndUpload')
        .mockResolvedValue(ResultWrapper.ok() as never)
      Object.assign(utilityService, {
        caseStatusLookup: jest
          .fn()
          .mockResolvedValue(ResultWrapper.ok({ id: 'status-published' })),
        getNextPublicationNumber: jest
          .fn()
          .mockResolvedValue(ResultWrapper.ok(1)),
      })
      Object.assign(journalService, {
        create: jest
          .fn()
          .mockResolvedValue(ResultWrapper.ok({ advert: { id: 'advert-1' } })),
      })
      Object.assign(advertMainTypeModel, {
        findAll: jest.fn().mockResolvedValue([]),
      })
      Object.assign(caseAdditionsModel, {
        findAll: jest.fn().mockResolvedValue([
          {
            caseAddition: {
              content: '<!-- drög --><p>Viðauki</p>',
              update: updateAddition,
            },
          },
        ]),
      })

      await caseService.publishCases({ caseIds: ['case-1'] })

      expect(updateAddition).toHaveBeenCalledWith(
        { content: '<p>Viðauki</p>' },
        { transaction },
      )
    })
  })

  describe('updateCaseStatus (unpublish)', () => {
    const advertId = 'advert-1'
    const currentUser = { id: 'user-1' } as never

    let updateItemInIndex: jest.SpyInstance
    let afterCommitCallbacks: Array<() => unknown>

    const runAfterCommit = async () => {
      afterCommitCallbacks.forEach((cb) => cb())
      // The hook starts the reindex without awaiting it; let it settle.
      await new Promise((resolve) => setImmediate(resolve))
    }

    beforeEach(() => {
      afterCommitCallbacks = []
      jest.spyOn(sequelize, 'transaction').mockResolvedValue({
        commit: jest.fn(),
        rollback: jest.fn(),
        afterCommit: (cb: () => unknown) => {
          afterCommitCallbacks.push(cb)
        },
      } as never)
      updateItemInIndex = jest
        .spyOn(runner, 'updateItemInIndex')
        .mockResolvedValue({ advertId, success: true })
      Object.assign(caseUpdateService, {
        updateCaseStatus: jest.fn().mockResolvedValue(ResultWrapper.ok()),
      })
      Object.assign(casePublishedAdvertsModel, {
        findOne: jest.fn().mockResolvedValue({ advertId }),
      })
      Object.assign(utilityService, {
        advertStatusLookup: jest
          .fn()
          .mockResolvedValue(ResultWrapper.ok({ id: 'status-revoked' })),
      })
      jest
        .spyOn(journalService, 'updateAdvert')
        .mockResolvedValue(ResultWrapper.ok({ advert: {} }) as never)
    })

    afterEach(() => {
      jest.restoreAllMocks()
    })

    it('reindexes the revoked advert after the unpublish commits', async () => {
      await caseService.updateCaseStatus(
        'case-1',
        { status: CaseStatusEnum.Unpublished } as never,
        currentUser,
      )

      expect(updateItemInIndex).not.toHaveBeenCalled()
      await runAfterCommit()
      expect(updateItemInIndex).toHaveBeenCalledWith(advertId)
    })

    it('does not reindex for any other status change', async () => {
      await caseService.updateCaseStatus(
        'case-1',
        { status: CaseStatusEnum.Published } as never,
        currentUser,
      )

      await runAfterCommit()
      expect(afterCommitCallbacks).toHaveLength(0)
      expect(updateItemInIndex).not.toHaveBeenCalled()
    })

    it('logs and does not fail the unpublish when reindexing throws', async () => {
      updateItemInIndex.mockRejectedValueOnce(new Error('opensearch down'))
      const logError = jest.spyOn(
        (caseService as unknown as { logger: { error: () => void } }).logger,
        'error',
      )

      const result = await caseService.updateCaseStatus(
        'case-1',
        { status: CaseStatusEnum.Unpublished } as never,
        currentUser,
      )

      expect(result.result.ok).toBe(true)
      await runAfterCommit()
      expect(logError).toHaveBeenCalledWith(
        'Failed to reindex revoked advert',
        expect.objectContaining({ advertId, caseId: 'case-1' }),
      )
    })
  })

  describe('rejectCase', () => {
    const caseId = 'case-1'
    const applicationId = 'application-1'
    const advertId = 'advert-1'

    const allowedStatuses = [
      CaseStatusEnum.Submitted,
      CaseStatusEnum.InProgress,
      CaseStatusEnum.InReview,
      CaseStatusEnum.ReadyForPublishing,
    ]
    const refusedStatuses = [
      CaseStatusEnum.Published,
      CaseStatusEnum.Unpublished,
      CaseStatusEnum.Rejected,
    ]

    let findByPk: jest.Mock
    let updateCase: jest.Mock
    let findPublishedAdvert: jest.Mock
    let updateAdvert: jest.SpyInstance
    let rejectApplication: jest.Mock

    const givenCaseIn = (status: CaseStatusEnum) =>
      findByPk.mockResolvedValue({
        id: caseId,
        applicationId,
        statusId: `status-${status}`,
        status: { title: status },
      })

    beforeEach(() => {
      jest.spyOn(sequelize, 'transaction').mockResolvedValue({
        commit: jest.fn(),
        rollback: jest.fn(),
        afterCommit: jest.fn(),
      } as never)
      findByPk = jest.fn()
      updateCase = jest.fn().mockResolvedValue([1])
      Object.assign(caseModel, { findByPk, update: updateCase })
      findPublishedAdvert = jest.fn().mockResolvedValue({ advertId })
      Object.assign(casePublishedAdvertsModel, {
        findOne: findPublishedAdvert,
      })
      rejectApplication = jest.fn().mockResolvedValue(ResultWrapper.ok())
      Object.assign(utilityService, {
        caseStatusLookup: jest
          .fn()
          .mockResolvedValue(ResultWrapper.ok({ id: 'status-rejected' })),
        advertStatusLookup: jest
          .fn()
          .mockResolvedValue(
            ResultWrapper.ok({ id: 'advert-status-rejected' }),
          ),
        rejectApplication,
      })
      updateAdvert = jest
        .spyOn(journalService, 'updateAdvert')
        .mockResolvedValue(ResultWrapper.ok({ advert: {} }) as never)
    })

    afterEach(() => {
      jest.restoreAllMocks()
    })

    it('covers every case status', () => {
      expect([...allowedStatuses, ...refusedStatuses].sort()).toEqual(
        Object.values(CaseStatusEnum).sort(),
      )
    })

    it.each(refusedStatuses)(
      'refuses a case that is %s and writes nothing',
      async (status) => {
        givenCaseIn(status)

        const result = await caseService.rejectCase(caseId)

        expect(result.result.ok).toBe(false)
        expect((result.result as { error: { code: number } }).error.code).toBe(
          400,
        )
        expect(updateCase).not.toHaveBeenCalled()
        expect(updateAdvert).not.toHaveBeenCalled()
        expect(rejectApplication).not.toHaveBeenCalled()
      },
    )

    it.each(allowedStatuses)('rejects a case that is %s', async (status) => {
      givenCaseIn(status)
      findPublishedAdvert.mockResolvedValue(null)

      const result = await caseService.rejectCase(caseId)

      expect(result.result.ok).toBe(true)
      expect(updateCase).toHaveBeenCalledWith(
        { statusId: 'status-rejected' },
        expect.objectContaining({
          where: { id: caseId, statusId: `status-${status}` },
        }),
      )
    })

    it('refuses when the status changed after the case was read', async () => {
      givenCaseIn(CaseStatusEnum.ReadyForPublishing)
      updateCase.mockResolvedValue([0])

      const result = await caseService.rejectCase(caseId)

      expect((result.result as { error: { code: number } }).error.code).toBe(
        409,
      )
      expect(findPublishedAdvert).not.toHaveBeenCalled()
      expect(updateAdvert).not.toHaveBeenCalled()
      expect(rejectApplication).not.toHaveBeenCalled()
    })

    it('loads the case with its status', async () => {
      givenCaseIn(CaseStatusEnum.Submitted)
      findPublishedAdvert.mockResolvedValue(null)

      await caseService.rejectCase(caseId)

      expect(findByPk).toHaveBeenCalledWith(
        caseId,
        expect.objectContaining({
          include: expect.arrayContaining([CaseStatusModel]),
        }),
      )
    })

    it('returns 404 for a case that does not exist', async () => {
      findByPk.mockResolvedValue(null)

      const result = await caseService.rejectCase(caseId)

      expect((result.result as { error: { code: number } }).error.code).toBe(
        404,
      )
      expect(updateCase).not.toHaveBeenCalled()
    })
  })

  describe('createCaseByApplication', () => {
    it('hands the create service the caller it was given', async () => {
      const createCaseByApplication = jest
        .fn()
        .mockResolvedValue(ResultWrapper.ok({ id: 'case-1' }))
      Object.assign(caseCreateService, { createCaseByApplication })
      jest
        .spyOn(caseService, 'createCaseHistory')
        .mockResolvedValue(ResultWrapper.ok())
      const caller = {
        nationalId: '0101010000',
        involvedPartyIds: ['party-1'],
        isAdmin: false,
      }

      const application = { id: 'app-1' } as never

      await caseService.createCaseByApplication(application, caller)

      expect(createCaseByApplication).toHaveBeenCalledWith(application, caller)
    })
  })
})
