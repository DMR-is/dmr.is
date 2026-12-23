/**
 * Proves which body parser each request meets, with the parsers mounted in the
 * order `main.ts` mounts them.
 */
import request from 'supertest'

import type { INestApplication } from '@nestjs/common'
import { Body, Controller, HttpCode, Post } from '@nestjs/common'
import { Test } from '@nestjs/testing'

import { IImportUploadService } from '@dmr.is/doe-modules/import-upload'

import { applyApiRouting } from '#src/api-routing'
import { applyBodyLimits } from '#src/body-limits'
import { ImportUploadLocalController } from '#src/modules/import-upload/import-upload-local.controller'

const ONE_MB = 1024 * 1024
const BUCKET_VARIABLE = 'AWS_SALARY_ANALYSIS_FILES_BUCKET'
const LOCAL_UPLOAD = '/api/v1/imports/local?key=some-key'

// A test-only route that reports what the parser handed it.
// eslint-disable-next-line local-rules/require-controller-auth-decorators
@Controller({ path: 'body-limit-echo', version: '1' })
class BodyLimitEchoController {
  @Post()
  @HttpCode(200)
  echo(@Body() body: { content?: string }) {
    return { length: body.content?.length ?? null }
  }
}

describe('request body parsing', () => {
  const originalBucket = process.env[BUCKET_VARIABLE]
  const storeLocalUpload = jest.fn()
  let app: INestApplication

  const start = async (bucket?: string) => {
    if (bucket === undefined) {
      delete process.env[BUCKET_VARIABLE]
    } else {
      process.env[BUCKET_VARIABLE] = bucket
    }

    // The upload controller is registered here in both cases, so that a request
    // shows whether the raw parser ran and not only that the route is missing.
    const module = await Test.createTestingModule({
      controllers: [BodyLimitEchoController, ImportUploadLocalController],
      providers: [
        { provide: IImportUploadService, useValue: { storeLocalUpload } },
      ],
    }).compile()

    app = module.createNestApplication({ logger: false })
    applyBodyLimits(app)
    applyApiRouting(app)
    await app.init()
  }

  beforeEach(() => {
    storeLocalUpload.mockReset()
  })

  afterEach(async () => {
    await app?.close()
  })

  afterAll(() => {
    if (originalBucket === undefined) {
      delete process.env[BUCKET_VARIABLE]
    } else {
      process.env[BUCKET_VARIABLE] = originalBucket
    }
  })

  it('hands a 20 MB local upload to the handler whole when no bucket is configured', async () => {
    await start()
    const workbook = Buffer.alloc(20 * ONE_MB, 7)

    const res = await request(app.getHttpServer())
      .put(LOCAL_UPLOAD)
      .set('Content-Type', 'application/octet-stream')
      .send(workbook)

    expect(res.status).toBe(204)
    expect(storeLocalUpload).toHaveBeenCalledTimes(1)
    const [key, stored] = storeLocalUpload.mock.calls[0]
    expect(key).toBe('some-key')
    expect(workbook.equals(stored)).toBe(true)
  }, 30000)

  it('does not read raw uploads when a bucket is configured', async () => {
    await start('some-bucket')

    const res = await request(app.getHttpServer())
      .put(LOCAL_UPLOAD)
      .set('Content-Type', 'application/octet-stream')
      .send(Buffer.from('workbook'))

    expect(res.status).toBe(400)
    expect(storeLocalUpload).not.toHaveBeenCalled()
  }, 30000)

  it.each([
    ['JSON', 'json'],
    ['urlencoded', 'form'],
  ])(
    'accepts a %s body just under 6 MB and refuses one over it',
    async (_name, type) => {
      await start('some-bucket')
      const post = (length: number) =>
        request(app.getHttpServer())
          .post('/api/v1/body-limit-echo')
          .type(type)
          .send({ content: 'x'.repeat(length) })

      const accepted = await post(6 * ONE_MB - 1024)
      const refused = await post(6 * ONE_MB + 1024)

      expect(accepted.status).toBe(200)
      expect(accepted.body).toEqual({ length: 6 * ONE_MB - 1024 })
      expect(refused.status).toBe(413)
    },
    30000,
  )
})
