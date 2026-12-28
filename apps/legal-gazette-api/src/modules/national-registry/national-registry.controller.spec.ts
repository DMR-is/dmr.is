/**
 * The registry lookup over HTTP, with the real decorators, `AuthorizationGuard`
 * and rate limit. Only the token check and the services behind the route are
 * stubbed.
 */
import request from 'supertest'

import {
  BadGatewayException,
  CanActivate,
  ExecutionContext,
  INestApplication,
  NotFoundException,
} from '@nestjs/common'
import { APP_FILTER } from '@nestjs/core'
import { Test } from '@nestjs/testing'
import { ThrottlerModule } from '@nestjs/throttler'

import {
  GlobalExceptionFilter,
  HttpExceptionFilter,
} from '@dmr.is/shared-filters'
import { TokenJwtAuthGuard } from '@dmr.is/shared-modules/guards/auth'

import { applyApiRouting } from '#src/api-routing'
import { UserContext } from '#src/core/context/user/user.context'
import { asStaffToken } from '#src/core/guards/token-surface/staff-token.testing'
import { IUsersService } from '#src/modules/users/users.service.interface'

import { LGNationalRegistryController } from './national-registry.controller'
import { ILGNationalRegistryService } from './national-registry.service.interface'

const LOOKUP_ID = '0101303019'

const REGISTRY_ENTITY = {
  stada: '1',
  kennitala: LOOKUP_ID,
  nafn: 'Test Person',
  loghHusk: 'Test Domicile',
  heimili: 'Prófgata 1',
  postaritun: '101-Reykjavík',
  sveitarfelag: 'Reykjavík',
  svfNr: '0000',
  kynkodi: 1,
}

const applicant = (nationalId: string, actorNationalId?: string) => ({
  nationalId,
  scope: ['@logbirtingablad.is/lg-application-web'],
  actor: actorNationalId ? { nationalId: actorNationalId } : undefined,
})
const STAFF = asStaffToken({ nationalId: 'staff-1' })

describe('LGNationalRegistryController over HTTP', () => {
  let app: INestApplication
  const registry: jest.Mocked<ILGNationalRegistryService> = {
    getEntityByNationalId: jest.fn(),
    getEntityNameByNationalId: jest.fn(),
  }
  const users: jest.Mocked<Pick<IUsersService, 'getUserByNationalId'>> = {
    getUserByNationalId: jest.fn(),
  }

  /** Stands in for TokenJwtAuthGuard: the verified claims arrive in a header. */
  const tokenFromHeader: CanActivate = {
    canActivate: (context: ExecutionContext) => {
      const req = context.switchToHttp().getRequest()
      req.user = JSON.parse(req.headers['x-test-user'])
      return true
    },
  }

  const lookUp = (user: object, nationalId = LOOKUP_ID) =>
    request(app.getHttpServer())
      .get(`/api/v1/national-registry/entity/${nationalId}`)
      .set('x-test-user', JSON.stringify(user))

  // A new app per test, so every test starts with an unused allowance
  beforeEach(async () => {
    registry.getEntityByNationalId.mockResolvedValue({
      entity: REGISTRY_ENTITY,
    })
    users.getUserByNationalId.mockImplementation(async (nationalId) => {
      if (nationalId !== STAFF.nationalId) throw new NotFoundException()
      return {
        id: 'admin-1',
        nationalId,
        name: 'Test Staff',
        email: 'staff@example.is',
        isActive: true,
      }
    })

    const module = await Test.createTestingModule({
      imports: [
        // The app's own setting, see app.module.ts
        ThrottlerModule.forRoot([
          { name: 'default', ttl: 3600000, limit: 5000 },
        ]),
      ],
      controllers: [LGNationalRegistryController],
      providers: [
        UserContext,
        { provide: ILGNationalRegistryService, useValue: registry },
        { provide: IUsersService, useValue: users },
        // Registered in the order AppModule registers them
        { provide: APP_FILTER, useClass: GlobalExceptionFilter },
        { provide: APP_FILTER, useClass: HttpExceptionFilter },
      ],
    })
      .overrideGuard(TokenJwtAuthGuard)
      .useValue(tokenFromHeader)
      .compile()

    app = module.createNestApplication({ logger: false })
    applyApiRouting(app)
    await app.init()
  }, 60000)

  afterEach(async () => {
    await app?.close()
  })

  describe('access', () => {
    it.each([
      [
        'a user who is neither an applicant nor staff',
        asStaffToken({ nationalId: 'other-1' }),
      ],
      [
        'a token that names no person',
        { scope: applicant('applicant-1').scope },
      ],
    ])('refuses %s with 403', async (_who, user) => {
      const res = await lookUp(user)

      expect(res.status).toBe(403)
      expect(registry.getEntityByNationalId).not.toHaveBeenCalled()
    })
  })

  describe('response', () => {
    it.each([
      ['an applicant', applicant('applicant-1')],
      ['staff', STAFF],
    ])('gives %s the five fields the forms use', async (_who, user) => {
      const res = await lookUp(user)

      expect(res.status).toBe(200)
      expect(res.body).toEqual({
        entity: {
          kennitala: LOOKUP_ID,
          nafn: 'Test Person',
          heimili: 'Prófgata 1',
          postaritun: '101-Reykjavík',
          sveitarfelag: 'Reykjavík',
        },
      })
    })

    it('answers entity: null when the registry has no entity', async () => {
      registry.getEntityByNationalId.mockResolvedValue({ entity: null })

      const res = await lookUp(applicant('applicant-1'))

      expect(res.status).toBe(200)
      expect(res.body).toEqual({ entity: null })
    })

    it('passes on the status of a failed lookup', async () => {
      registry.getEntityByNationalId.mockRejectedValue(
        new BadGatewayException(),
      )

      const res = await lookUp(applicant('applicant-1'))

      expect(res.status).toBe(502)
    })

    it('refuses an invalid national id with 400', async () => {
      const res = await lookUp(applicant('applicant-1'), '1234567890')

      expect(res.status).toBe(400)
      expect(registry.getEntityByNationalId).not.toHaveBeenCalled()
    })
  })

  describe('lookups per hour', () => {
    const LIMIT = 60

    const useAllowance = async (user: object) => {
      for (let i = 0; i < LIMIT; i++) {
        const res = await lookUp(user)
        expect(res.status).toBe(200)
      }
    }

    it('answers 429 when an applicant is over the limit', async () => {
      await useAllowance(applicant('applicant-1'))

      const res = await lookUp(applicant('applicant-1'))

      expect(res.status).toBe(429)
      expect(registry.getEntityByNationalId).toHaveBeenCalledTimes(LIMIT)
    })

    it('counts each applicant separately', async () => {
      await useAllowance(applicant('applicant-1'))

      const res = await lookUp(applicant('applicant-2'))

      expect(res.status).toBe(200)
    })

    it('counts a delegated session by the person signed in', async () => {
      await useAllowance(applicant('company-1', 'applicant-1'))

      const samePerson = await lookUp(applicant('company-2', 'applicant-1'))
      const colleague = await lookUp(applicant('company-1', 'applicant-2'))

      expect(samePerson.status).toBe(429)
      expect(colleague.status).toBe(200)
    })

    it('does not limit staff', async () => {
      await useAllowance(STAFF)

      const res = await lookUp(STAFF)

      expect(res.status).toBe(200)
    })
  })
})
