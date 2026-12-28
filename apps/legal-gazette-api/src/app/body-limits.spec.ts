/**
 * Proves the request-body limit through the real `AppModule`, not by reading
 * `main.ts`. Express's default JSON limit is 100 KB, and an advert's HTML is
 * saved whole in one request, so a long court publication was refused with 413
 * before any handler ran.
 *
 * At `init()` Nest mounts its own 100 KB `jsonParser` and `urlencodedParser`
 * unless parsers with those names are already on the router. Calling
 * `applyBodyLimits` after `init()` leaves Nest's parsers in front and every
 * large body gets 413 again, which is why this spec mounts it in the same order
 * `main.ts` does.
 */
import { Sequelize } from 'sequelize-typescript'
import request from 'supertest'

import type { INestApplication } from '@nestjs/common'
import { Body, Controller, HttpCode, Post } from '@nestjs/common'
import { Test } from '@nestjs/testing'

import { CLSMiddleware, LogRequestMiddleware } from '@dmr.is/shared-middleware'

import { applyApiRouting } from '../api-routing'
import { applyBodyLimits, MAX_REQUEST_BODY_BYTES } from '../body-limits'
import { AppModule } from './app.module'

// A test-only route that reports what the parser handed it. Auth is beside
// the point here and would only add a token to forge.
// eslint-disable-next-line local-rules/require-controller-auth-decorators
@Controller({ path: 'body-limit-echo', version: '1' })
class BodyLimitEchoController {
  @Post()
  @HttpCode(200)
  echo(@Body() body: { content?: string }) {
    return { length: body.content?.length ?? null }
  }
}

describe('request body limits', () => {
  let app: INestApplication
  let cls: jest.SpyInstance
  let logRequest: jest.SpyInstance

  beforeAll(async () => {
    logRequest = jest
      .spyOn(LogRequestMiddleware.prototype, 'use')
      .mockImplementation((_req, _res, next) => next())

    const module = await Test.createTestingModule({
      imports: [AppModule],
      controllers: [BodyLimitEchoController],
    })
      .overrideProvider(Sequelize)
      .useValue({ repositoryMode: false, close: () => Promise.resolve() })
      .compile()

    app = module.createNestApplication()
    applyBodyLimits(app)
    applyApiRouting(app)
    await app.init()
  }, 120000)

  // CLSMiddleware would open a real transaction against the stubbed Sequelize;
  // what is under test is the body parser in front of it.
  // Before each test: `jest.preset.js` restores spies between tests, and with an
  // excluded route Nest looks `use` up on every request
  beforeEach(() => {
    cls = jest
      .spyOn(CLSMiddleware.prototype, 'use')
      .mockImplementation(async (_req, _res, next) => next())
  })

  afterAll(async () => {
    cls?.mockRestore()
    logRequest?.mockRestore()
    await app?.close()
  })

  it('SPECIFIED: a JSON body well over 100 KB reaches the handler whole', async () => {
    // About the HTML of a 39-page court publication, and over Express's
    // 100 KB default.
    const content = 'x'.repeat(300 * 1024)

    const res = await request(app.getHttpServer())
      .post('/api/v1/body-limit-echo')
      .send({ content })

    expect(res.status).toBe(200)
    expect(res.body).toEqual({ length: content.length })
  }, 30000)

  it('SPECIFIED: a urlencoded body well over 100 KB reaches the handler whole', async () => {
    const content = 'x'.repeat(300 * 1024)

    const res = await request(app.getHttpServer())
      .post('/api/v1/body-limit-echo')
      .type('form')
      .send({ content })

    expect(res.status).toBe(200)
    expect(res.body).toEqual({ length: content.length })
  }, 30000)

  it('SPECIFIED: a JSON body over the limit is still refused with 413', async () => {
    const content = 'x'.repeat(MAX_REQUEST_BODY_BYTES + 1024)

    const res = await request(app.getHttpServer())
      .post('/api/v1/body-limit-echo')
      .send({ content })

    expect(res.status).toBe(413)
  }, 30000)
})
