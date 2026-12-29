/**
 * The two publication lists over HTTP, with the real decorators, query
 * validation and `AuthorizationGuard`. Only the token check and the
 * services behind the routes are stubbed.
 */
import request from 'supertest'

import {
  CanActivate,
  ExecutionContext,
  INestApplication,
  NotFoundException,
  ValidationPipe,
} from '@nestjs/common'
import { Test } from '@nestjs/testing'

import { TokenJwtAuthGuard } from '@dmr.is/shared-modules/guards/auth'

import { applyApiRouting } from '#src/api-routing'
import { UserContext } from '#src/core/context/user/user.context'
import { CanEditGuard } from '#src/core/guards/advert-guards/can-edit.guard'
import { CanEditOrPublishGuard } from '#src/core/guards/advert-guards/can-edit-or-publish.guard'
import { CanReadPublicationGuard } from '#src/core/guards/advert-guards/can-read-publication.guard'
import { IUsersService } from '#src/modules/users/users.service.interface'

import { AdvertPublicationController } from './publication.controller'
import { IPublicationService } from './publication.service.interface'
import { PublicationSearchTrackingService } from './publication-search-tracking.service'

const LIST = '/api/v1/publications'
const COMBINED_HTML = '/api/v1/publications/get-combined-html'

const reader = (nationalId: string) => ({
  nationalId,
  scope: '@logbirtingablad.is/logbirtingabladid',
})

describe('AdvertPublicationController over HTTP', () => {
  let app: INestApplication
  const publications = {
    getPublications: jest.fn(),
    getPublicationsCombinedHTML: jest.fn(),
  }

  /** Stands in for TokenJwtAuthGuard: the verified claims arrive in a header. */
  const tokenFromHeader: CanActivate = {
    canActivate: (context: ExecutionContext) => {
      const req = context.switchToHttp().getRequest()
      req.user = JSON.parse(req.headers['x-test-user'])
      return true
    },
  }

  const get = (path: string, query: object = {}, user = reader('reader-1')) =>
    request(app.getHttpServer())
      .get(path)
      .query(query)
      .set('x-test-user', JSON.stringify(user))

  beforeEach(async () => {
    publications.getPublications.mockResolvedValue({
      publications: [],
      paging: { page: 1, pageSize: 10, totalItems: 0 },
    })
    publications.getPublicationsCombinedHTML.mockResolvedValue({
      publicationsHtml: ['<p>Efni</p>'],
    })

    const allow = { canActivate: () => true }
    const module = await Test.createTestingModule({
      controllers: [AdvertPublicationController],
      providers: [
        UserContext,
        { provide: IPublicationService, useValue: publications },
        {
          provide: PublicationSearchTrackingService,
          useValue: { track: jest.fn() },
        },
        {
          provide: IUsersService,
          useValue: {
            getUserByNationalId: jest
              .fn()
              .mockRejectedValue(new NotFoundException()),
          },
        },
      ],
    })
      .overrideGuard(TokenJwtAuthGuard)
      .useValue(tokenFromHeader)
      .overrideGuard(CanReadPublicationGuard)
      .useValue(allow)
      .overrideGuard(CanEditGuard)
      .useValue(allow)
      .overrideGuard(CanEditOrPublishGuard)
      .useValue(allow)
      .compile()

    app = module.createNestApplication({ logger: false })
    applyApiRouting(app)
    // The app's own setting, see main.ts
    app.useGlobalPipes(
      new ValidationPipe({
        transform: true,
        whitelist: true,
        transformOptions: { enableImplicitConversion: true },
      }),
    )
    // One open server: supertest would otherwise start one per request
    await app.listen(0, '127.0.0.1')
  }, 60000)

  afterEach(async () => {
    await app?.close()
  })

  describe.each([
    ['the list', LIST, publications.getPublications],
    [
      'the combined HTML',
      COMBINED_HTML,
      publications.getPublicationsCombinedHTML,
    ],
  ])('page size of %s', (_name, path, serviceMethod) => {
    it.each([
      ['10 by default', {}, 10],
      ['the size asked for', { pageSize: 25 }, 25],
      ['at most 100', { pageSize: 100 }, 100],
    ])('is %s', async (_case, query, pageSize) => {
      const res = await get(path, query)

      expect(res.status).toBe(200)
      expect(serviceMethod).toHaveBeenCalledWith(
        expect.objectContaining({ page: 1, pageSize }),
      )
    })

    it.each([-1, 101])('answers 400 for %s', async (pageSize) => {
      const res = await get(path, { pageSize })

      expect(res.status).toBe(400)
      expect(serviceMethod).not.toHaveBeenCalled()
    })
  })
})
