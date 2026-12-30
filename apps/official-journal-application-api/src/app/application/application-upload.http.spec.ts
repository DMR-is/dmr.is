import request from 'supertest'

import type { INestApplication } from '@nestjs/common'
import { VersioningType } from '@nestjs/common'
import { Test } from '@nestjs/testing'

import { LOGGER_PROVIDER } from '@dmr.is/logging'
import {
  ApplicationOwnershipGuard,
  IApplicationService,
  InvolvedPartyGuard,
  ISignatureService,
  IUserService,
  OwnInvolvedPartyGuard,
} from '@dmr.is/ojoi-modules'
import { TokenJwtAuthGuard } from '@dmr.is/shared-modules'
import { ResultWrapper } from '@dmr.is/types'

import { ApplicationGuard } from '../guards/application.guard'
import { ApplicationController } from './application.controller'

const URL = '/api/v1/applications/6f1c1a3e-2b4d-4c5e-9f60-7a8b9c0d1e2f/upload'
const LIMIT = 20_000_000

describe('POST applications/:id/upload', () => {
  let app: INestApplication
  const uploadAttachments = jest.fn()

  beforeAll(async () => {
    const builder = Test.createTestingModule({
      controllers: [ApplicationController],
      providers: [
        { provide: IApplicationService, useValue: { uploadAttachments } },
        { provide: ISignatureService, useValue: {} },
        { provide: IUserService, useValue: {} },
        { provide: LOGGER_PROVIDER, useValue: { debug: jest.fn() } },
      ],
    })
    for (const guard of [
      TokenJwtAuthGuard,
      ApplicationGuard,
      ApplicationOwnershipGuard,
      InvolvedPartyGuard,
      OwnInvolvedPartyGuard,
    ]) {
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
    uploadAttachments.mockResolvedValue(ResultWrapper.ok({ files: [] }))
  })

  const upload = (...sizes: Array<number>) =>
    sizes.reduce(
      (req, size, index) =>
        req.attach('files', Buffer.alloc(size), {
          filename: `skjal-${index}.pdf`,
          contentType: 'application/pdf',
        }),
      request(app.getHttpServer()).post(URL),
    )

  it('accepts 10 files', async () => {
    await upload(...Array(10).fill(10)).expect(201)

    expect(uploadAttachments.mock.calls[0][1]).toHaveLength(10)
  })

  it('refuses an 11th file', async () => {
    await upload(...Array(11).fill(10)).expect(400)

    expect(uploadAttachments).not.toHaveBeenCalled()
  })

  it('accepts a file just under 20 MB', async () => {
    await upload(LIMIT - 1).expect(201)
  })

  it('answers 400 to a file of exactly 20 MB', async () => {
    const { body } = await upload(LIMIT).expect(400)

    expect(body.message).toBe('File size exceeds the limit of 20MB.')
  })

  it('answers 413 to a file over 20 MB', async () => {
    await upload(LIMIT + 1).expect(413)

    expect(uploadAttachments).not.toHaveBeenCalled()
  })

  it('refuses form fields that are not files', async () => {
    await upload(10).field('title', 'Titill').expect(400)

    expect(uploadAttachments).not.toHaveBeenCalled()
  })
})
