import request from 'supertest'

import type { INestApplication } from '@nestjs/common'
import { VersioningType } from '@nestjs/common'
import { Test } from '@nestjs/testing'

import { LOGGER_PROVIDER } from '@dmr.is/logging'
import {
  ICaseService,
  ICommentServiceV2,
  IJournalService,
  IPriceService,
} from '@dmr.is/ojoi-modules'
import { RoleGuard, StaffTokenGuard } from '@dmr.is/ojoi-modules/guards/auth'
import { TokenJwtAuthGuard } from '@dmr.is/shared-modules'
import { ResultWrapper } from '@dmr.is/types'

import { CaseController } from './case.controller'

import { Client } from '@opensearch-project/opensearch'

const ADVERT_URL =
  '/api/v1/cases/advert/6f1c1a3e-2b4d-4c5e-9f60-7a8b9c0d1e2f'
const LIMIT = 20_000_000

describe('PDF replacement', () => {
  let app: INestApplication
  const uploadAdvertPDF = jest.fn()
  const uploadCorrectionPDF = jest.fn()

  beforeAll(async () => {
    const builder = Test.createTestingModule({
      controllers: [CaseController],
      providers: [
        { provide: ICaseService, useValue: {} },
        { provide: IPriceService, useValue: {} },
        { provide: ICommentServiceV2, useValue: {} },
        {
          provide: IJournalService,
          useValue: { uploadAdvertPDF, uploadCorrectionPDF },
        },
        { provide: LOGGER_PROVIDER, useValue: { debug: jest.fn() } },
        { provide: Client, useValue: null },
      ],
    })
    for (const guard of [TokenJwtAuthGuard, StaffTokenGuard, RoleGuard]) {
      builder.overrideGuard(guard).useValue({ canActivate: () => true })
    }
    const module = await builder.compile()

    app = module.createNestApplication()
    app.setGlobalPrefix('api')
    app.enableVersioning({ type: VersioningType.URI })
    await app.init()
  }, 60000)

  afterAll(async () => {
    await app?.close()
  })

  beforeEach(() => {
    uploadAdvertPDF.mockResolvedValue(ResultWrapper.ok({}))
    uploadCorrectionPDF.mockResolvedValue(ResultWrapper.ok({}))
  })

  describe.each([
    {
      route: 'an advert',
      url: `${ADVERT_URL}/pdf-replacement`,
      service: uploadAdvertPDF,
    },
    {
      route: 'a correction',
      url: `${ADVERT_URL}/correction/0b8f3f5e-6a55-4d0c-8f0e-3c1d2e4f5a6b/pdf-replacement`,
      service: uploadCorrectionPDF,
    },
  ])('of $route', ({ url, service }) => {
    const upload = (...sizes: Array<number>) =>
      sizes.reduce(
        (req, size) =>
          req.attach('file', Buffer.alloc(size), {
            filename: 'skjal.pdf',
            contentType: 'application/pdf',
          }),
        request(app.getHttpServer()).post(url),
      )

    it('accepts a file just under 20 MB', async () => {
      await upload(LIMIT - 1).expect(201)

      expect(service).toHaveBeenCalled()
    })

    it('answers 400 to a file of exactly 20 MB', async () => {
      const { body } = await upload(LIMIT).expect(400)

      expect(body.message).toBe('File size exceeds the limit of 20MB.')
    })

    it('answers 413 to a file over 20 MB', async () => {
      await upload(LIMIT + 1).expect(413)

      expect(service).not.toHaveBeenCalled()
    })

    it('refuses a second file', async () => {
      await upload(10, 10).expect(400)

      expect(service).not.toHaveBeenCalled()
    })

    it('refuses form fields that are not files', async () => {
      await upload(10).field('title', 'Titill').expect(400)

      expect(service).not.toHaveBeenCalled()
    })
  })
})
