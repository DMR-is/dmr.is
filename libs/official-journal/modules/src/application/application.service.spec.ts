import { Sequelize } from 'sequelize-typescript'

import { getModelToken } from '@nestjs/sequelize'
import { Test } from '@nestjs/testing'

import { LOGGER_PROVIDER } from '@dmr.is/logging'
import { IAWSService } from '@dmr.is/shared-modules'
import { ResultWrapper } from '@dmr.is/types'

import { AdditionalPartiesService } from '../additional-parties'
import { IAttachmentService } from '../attachments/attachment.service.interface'
import { IAuthService } from '../auth/auth.service.interface'
import { ICaseService } from '../case/case.service.interface'
import { ICommentServiceV2 } from '../comment/v2'
import { AdvertModel } from '../journal/models'
import { IPriceService } from '../price/price.service.interface'
import { ISignatureService } from '../signature/signature.service.interface'
import { IUtilityService } from '../utility/utility.service.interface'
import { ApplicationService } from './application.service'
import { wordBufferToHtml } from './utils'

jest.mock('./utils', () => ({ wordBufferToHtml: jest.fn() }))

const APPLICATION_ID = '6f1c1a3e-2b4d-4c5e-9f60-7a8b9c0d1e2f'
const CASE_ID = 'case-1'
const APPLICATION = {
  id: APPLICATION_ID,
  answers: { advert: { title: 'Titill' } },
} as never
const CASE_PARTY_ID = 'party-1'
const ANSWERS_PARTY_ID = 'party-2'
const CALLER = { nationalId: '0101010000', involvedPartyIds: [CASE_PARTY_ID] }
const FORBIDDEN = { code: 403, message: 'refused' }

const islandIsResponse = (status: number, body: unknown = {}) => ({
  ok: status >= 200 && status < 300,
  status,
  statusText: '',
  headers: { get: () => null },
  json: async () => body,
  text: async () => JSON.stringify(body),
})

const setup = async () => {
  const ownTransaction = { commit: jest.fn(), rollback: jest.fn() }

  const utilityService = {
    caseLookupByApplicationId: jest.fn().mockResolvedValue(
      ResultWrapper.ok({
        id: CASE_ID,
        advertId: null,
        involvedParty: { id: CASE_PARTY_ID, nationalId: '5501010000' },
      }),
    ),
    caseCommunicationStatusLookup: jest
      .fn()
      .mockResolvedValue(ResultWrapper.ok({ id: 'status-1' })),
  }
  const caseService = {
    createCaseByApplication: jest.fn().mockResolvedValue(ResultWrapper.ok()),
    checkSubmitterMayFileFor: jest.fn().mockResolvedValue(ResultWrapper.ok()),
    updateCase: jest.fn().mockResolvedValue(ResultWrapper.ok()),
    updateCaseCommunicationStatus: jest
      .fn()
      .mockResolvedValue(ResultWrapper.ok()),
    createCaseHistory: jest.fn().mockResolvedValue(ResultWrapper.ok()),
  }
  const commentService = {
    createSubmitComment: jest.fn().mockResolvedValue(ResultWrapper.ok()),
  }
  const authService = {
    xroadFetch: jest
      .fn()
      .mockResolvedValue(
        islandIsResponse(200, { answers: { advert: { title: 'Titill' } } }),
      ),
  }
  const additionalPartiesService = {
    syncCaseAdditionalParties: jest.fn().mockResolvedValue(undefined),
  }

  const priceService = {
    getFeeForApplication: jest
      .fn()
      .mockResolvedValue(ResultWrapper.ok({ price: 1 })),
  }

  const advertModel = { findAndCountAll: jest.fn() }
  const attachmentService = {
    getApplicationAttachment: jest
      .fn()
      .mockResolvedValue(
        ResultWrapper.ok({ attachment: { fileName: 'meginmal.docx' } }),
      ),
  }
  const s3Service = { getObjectBuffer: jest.fn() }

  const app = await Test.createTestingModule({
    providers: [
      ApplicationService,
      {
        provide: LOGGER_PROVIDER,
        useValue: {
          debug: jest.fn(),
          info: jest.fn(),
          warn: jest.fn(),
          error: jest.fn(),
        },
      },
      { provide: IAttachmentService, useValue: attachmentService },
      { provide: IUtilityService, useValue: utilityService },
      { provide: ICommentServiceV2, useValue: commentService },
      { provide: ICaseService, useValue: caseService },
      { provide: IAuthService, useValue: authService },
      { provide: ISignatureService, useValue: {} },
      { provide: IPriceService, useValue: priceService },
      { provide: IAWSService, useValue: s3Service },
      { provide: AdditionalPartiesService, useValue: additionalPartiesService },
      { provide: getModelToken(AdvertModel), useValue: advertModel },
      {
        provide: Sequelize,
        useValue: { transaction: jest.fn().mockResolvedValue(ownTransaction) },
      },
    ],
  }).compile()

  return {
    service: app.get(ApplicationService),
    advertModel,
    ownTransaction,
    utilityService,
    caseService,
    commentService,
    additionalPartiesService,
    authService,
    priceService,
    s3Service,
  }
}

describe('ApplicationService.postApplication', () => {
  const originalPath = process.env.XROAD_ISLAND_IS_PATH

  beforeAll(() => {
    process.env.XROAD_ISLAND_IS_PATH = 'https://xroad.test/r1/IS/GOV/island-is'
  })

  afterAll(() => {
    process.env.XROAD_ISLAND_IS_PATH = originalPath
  })

  it('creates a case when the application has none yet', async () => {
    const { service, utilityService, caseService } = await setup()
    utilityService.caseLookupByApplicationId.mockResolvedValue(
      ResultWrapper.err({ code: 404, message: 'Case not found' }),
    )

    await service.postApplication(APPLICATION, CALLER)

    expect(caseService.createCaseByApplication).toHaveBeenCalledWith(
      APPLICATION,
      CALLER,
    )
    expect(caseService.updateCase).not.toHaveBeenCalled()
  })

  it('updates the existing case and commits on a re-post', async () => {
    const { service, ownTransaction, caseService } = await setup()

    const result = await service.postApplication(APPLICATION, CALLER)

    expect(result.result.ok).toBe(true)
    expect(caseService.updateCase).toHaveBeenCalled()
    expect(caseService.createCaseByApplication).not.toHaveBeenCalled()
    expect(ownTransaction.commit).toHaveBeenCalled()
  })

  describe('a re-post', () => {
    const application = {
      id: APPLICATION_ID,
      answers: {
        advert: { title: 'Titill', involvedPartyId: ANSWERS_PARTY_ID },
      },
    } as never

    it("checks the caller against the case's own institution", async () => {
      const { service, caseService } = await setup()

      await service.postApplication(application, CALLER)

      expect(caseService.checkSubmitterMayFileFor).toHaveBeenCalledWith(
        application,
        CALLER,
        CASE_PARTY_ID,
        '5501010000',
      )
    })

    it("refuses a caller not linked to the case's institution, and writes nothing", async () => {
      const { service, caseService, commentService, additionalPartiesService } =
        await setup()
      caseService.checkSubmitterMayFileFor.mockResolvedValue(
        ResultWrapper.err(FORBIDDEN),
      )
      const caller = { ...CALLER, involvedPartyIds: [ANSWERS_PARTY_ID] }

      const result = await service.postApplication(application, caller)

      expect(result.result.ok).toBe(false)
      if (!result.result.ok) {
        expect(result.result.error).toMatchObject(FORBIDDEN)
      }
      expect(caseService.updateCase).not.toHaveBeenCalled()
      expect(
        additionalPartiesService.syncCaseAdditionalParties,
      ).not.toHaveBeenCalled()
      expect(caseService.updateCaseCommunicationStatus).not.toHaveBeenCalled()
      expect(commentService.createSubmitComment).not.toHaveBeenCalled()
      expect(caseService.createCaseHistory).not.toHaveBeenCalled()
      expect(caseService.createCaseByApplication).not.toHaveBeenCalled()
    })

    it('goes ahead for a caller who may file for the case', async () => {
      const { service, caseService } = await setup()

      const result = await service.postApplication(application, CALLER)

      expect(result.result.ok).toBe(true)
      expect(caseService.updateCase).toHaveBeenCalled()
      expect(caseService.createCaseHistory).toHaveBeenCalled()
    })
  })

  it('stores the text of a re-posted application in the case', async () => {
    const { service, caseService } = await setup()
    const application = {
      id: APPLICATION_ID,
      answers: {
        advert: {
          title: 'Titill',
          html: '<!-- drög --><p>Texti</p>',
        },
      },
    } as never

    await service.postApplication(application, CALLER)

    expect(caseService.updateCase).toHaveBeenCalledWith(
      CASE_ID,
      expect.objectContaining({
        advertHtml: '<p>Texti</p>',
      }),
      expect.anything(),
    )
  })

  it('leaves the text of the case alone when the application has none', async () => {
    const { service, caseService } = await setup()

    await service.postApplication(APPLICATION, CALLER)

    const [, body] = caseService.updateCase.mock.calls[0]
    expect(body.advertHtml).toBeUndefined()
  })

  describe('a re-post with its main text in a Word file', () => {
    const wordApplication = () =>
      ({
        id: APPLICATION_ID,
        answers: {
          advert: { title: 'Titill', html: '<p>Eldri texti</p>' },
          misc: { mainTextAsFile: true },
        },
      }) as never

    it('stores the text of the file in the case', async () => {
      const { service, caseService, s3Service } = await setup()
      s3Service.getObjectBuffer.mockResolvedValue(
        ResultWrapper.ok(Buffer.from('docx')),
      )
      jest.mocked(wordBufferToHtml).mockResolvedValue('<p>Úr skjali</p>')

      const result = await service.postApplication(wordApplication(), CALLER)

      expect(result.result.ok).toBe(true)
      expect(s3Service.getObjectBuffer).toHaveBeenCalledWith(
        `applications/${APPLICATION_ID}/meginmal/meginmal.docx`,
        undefined,
        { maxBytes: 20_000_000 },
      )
      const [, body] = caseService.updateCase.mock.calls[0]
      expect(body.advertHtml).toBe('<p>Úr skjali</p>')
    })

    it('answers 413 to a file over the limit and leaves the case as it is', async () => {
      const {
        service,
        ownTransaction,
        caseService,
        commentService,
        s3Service,
        additionalPartiesService,
      } = await setup()
      s3Service.getObjectBuffer.mockResolvedValue(
        ResultWrapper.err({ code: 413, message: 'Object exceeds the maximum' }),
      )

      const result = await service.postApplication(wordApplication(), CALLER)

      expect(result.result).toEqual({
        ok: false,
        error: {
          code: 413,
          message: 'Main text file size exceeds the limit of 20MB.',
        },
      })
      expect(caseService.updateCase).not.toHaveBeenCalled()
      expect(
        additionalPartiesService.syncCaseAdditionalParties,
      ).not.toHaveBeenCalled()
      expect(caseService.updateCaseCommunicationStatus).not.toHaveBeenCalled()
      expect(commentService.createSubmitComment).not.toHaveBeenCalled()
      expect(ownTransaction.rollback).toHaveBeenCalled()
      expect(ownTransaction.commit).not.toHaveBeenCalled()
    })

    it('goes ahead with the text in the answers when the file is not found', async () => {
      const { service, caseService, s3Service } = await setup()
      s3Service.getObjectBuffer.mockResolvedValue(
        ResultWrapper.err({ code: 500, message: 'Internal server error' }),
      )

      const result = await service.postApplication(wordApplication(), CALLER)

      expect(result.result.ok).toBe(true)
      const [, body] = caseService.updateCase.mock.calls[0]
      expect(body.advertHtml).toBe('<p>Eldri texti</p>')
    })

    it('goes ahead with the text in the answers when the file cannot be converted', async () => {
      const { service, caseService, s3Service } = await setup()
      s3Service.getObjectBuffer.mockResolvedValue(
        ResultWrapper.ok(Buffer.from('docx')),
      )
      jest.mocked(wordBufferToHtml).mockRejectedValue(new Error('not a zip'))

      const result = await service.postApplication(wordApplication(), CALLER)

      expect(result.result.ok).toBe(true)
      const [, body] = caseService.updateCase.mock.calls[0]
      expect(body.advertHtml).toBe('<p>Eldri texti</p>')
    })
  })

  it('uses the application it was given instead of reading it again', async () => {
    const { service, authService } = await setup()

    await service.postApplication(APPLICATION, CALLER)

    expect(authService.xroadFetch).not.toHaveBeenCalled()
  })

  it('does not create a duplicate case when a later step returns a 404', async () => {
    const { service, ownTransaction, caseService } = await setup()
    caseService.updateCase.mockResolvedValue(
      ResultWrapper.err({ code: 404, message: 'Case not found' }),
    )

    const result = await service.postApplication(APPLICATION, CALLER)

    expect(result.result.ok).toBe(false)
    expect(caseService.createCaseByApplication).not.toHaveBeenCalled()
    expect(ownTransaction.rollback).toHaveBeenCalled()
    expect(ownTransaction.commit).not.toHaveBeenCalled()
  })

  it('rolls back instead of committing half a re-post when the case update fails', async () => {
    const { service, ownTransaction, caseService } = await setup()
    caseService.updateCase.mockResolvedValue(
      ResultWrapper.err({ code: 400, message: 'Bad update' }),
    )

    const result = await service.postApplication(APPLICATION, CALLER)

    expect(result.result.ok).toBe(false)
    expect(caseService.createCaseByApplication).not.toHaveBeenCalled()
    expect(caseService.createCaseHistory).not.toHaveBeenCalled()
    expect(ownTransaction.rollback).toHaveBeenCalled()
    expect(ownTransaction.commit).not.toHaveBeenCalled()
  })
})

describe('ApplicationService.getPrice', () => {
  it('prices the application it is given, without fetching it again', async () => {
    const { service, authService, priceService } = await setup()

    const result = await service.getPrice(APPLICATION)

    expect(priceService.getFeeForApplication).toHaveBeenCalledWith(APPLICATION)
    expect(authService.xroadFetch).not.toHaveBeenCalled()
    expect(result.result.ok).toBe(true)
  })
})

describe('ApplicationService.getApplicationAdverts', () => {
  const TOTAL = 250
  const LABEL = { id: 'id-1', title: 'Titill', slug: 'titill' }

  const getAdverts = async (query: { page: number; pageSize: number }) => {
    const { service, advertModel } = await setup()
    advertModel.findAndCountAll.mockImplementation(
      async ({ limit, offset }: { limit: number; offset: number }) => ({
        rows: Array.from({ length: TOTAL }, (_, index) => ({
          id: `advert-${index + 1}`,
          subject: 'um gjaldskrá',
          documentHtml: '<p>Texti</p>',
          department: LABEL,
          type: LABEL,
        })).slice(offset, offset + limit),
        count: TOTAL,
      }),
    )

    return ResultWrapper.unwrap(await service.getApplicationAdverts(query))
  }

  it.each([
    { pageSize: 10, rows: 10, totalPages: 25 },
    { pageSize: 100, rows: 100, totalPages: 3 },
    { pageSize: 101, rows: 100, totalPages: 3 },
  ])(
    'returns $rows adverts for page size $pageSize',
    async ({ pageSize, rows, totalPages }) => {
      const { adverts, paging } = await getAdverts({ page: 1, pageSize })

      expect(adverts).toHaveLength(rows)
      expect(adverts[0].html).toBe('<p>Texti</p>')
      expect(paging).toMatchObject({ pageSize: rows, totalPages })
    },
  )

  it('starts page 2 at the advert after the last one on page 1', async () => {
    const { adverts } = await getAdverts({ page: 2, pageSize: 101 })

    expect(adverts[0].id).toBe('advert-101')
  })
})
