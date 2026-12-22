import {
  ExecutionContext,
  ForbiddenException,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common'
import { Reflector } from '@nestjs/core'
import { Test, TestingModule } from '@nestjs/testing'

import { getLogger } from '@dmr.is/logging'

import { UserDto } from '#lg-api/models/users.model'
import { IUsersService } from '#lg-api/modules/users/users.service.interface'

import { UserContext } from '../context/user/user.context'
import { ADMIN_KEY } from '../decorators/admin.decorator'
import { SCOPES_KEY } from './scope-guards/scopes.decorator'
import {
  asStaffToken,
  STAFF_CLIENT_ID,
} from './token-surface/staff-token.testing'
import { AuthorizationGuard } from './authorization.guard'

// One logger for every category, so a spec can count the refusal logs
jest.mock('@dmr.is/logging', () => {
  const logger = {
    debug: jest.fn(),
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  }
  return { ...jest.requireActual('@dmr.is/logging'), getLogger: () => logger }
})
const logger = jest.mocked(getLogger('AuthorizationGuard'))

interface MockUser {
  nationalId?: string
  scope?: string
  aud?: unknown
  azp?: unknown
  client_id?: unknown
  actor?: unknown
}
describe('AuthorizationGuard', () => {
  let guard: AuthorizationGuard
  let reflector: Reflector
  let usersService: jest.Mocked<IUsersService>
  // Helper to create mock ExecutionContext
  // A user is a legal-gazette-web token unless the test says otherwise
  const createMockContext = (
    user: MockUser | null = null,
    request: Record<string, unknown> = {},
  ): ExecutionContext => {
    const mockRequest = {
      ...request,
      user: user && asStaffToken(user),
    }
    return {
      switchToHttp: () => ({
        getRequest: () => mockRequest,
      }),
      getHandler: () => jest.fn(),
      getClass: () => jest.fn(),
    } as unknown as ExecutionContext
  }
  // Helper to create a mock UserDto
  const createMockUserDto = (nationalId = '1234567890'): UserDto => ({
    id: 'user-123',
    nationalId,
    name: 'Test User',
    email: 'test@test.com',
    phone: '1234567',
    isActive: true,
  })
  // Error thrown when user is not found in database (findOneOrThrow)
  const userNotFoundError = new NotFoundException('User not found')
  beforeEach(async () => {
    const mockUsersService = {
      getUserByNationalId: jest.fn(),
      getEmployees: jest.fn(),
    }
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AuthorizationGuard,
        {
          provide: Reflector,
          useValue: {
            getAllAndOverride: jest.fn(),
          },
        },
        {
          provide: UserContext,
          useValue: { user: undefined },
        },
        {
          provide: IUsersService,
          useValue: mockUsersService,
        },
      ],
    }).compile()
    guard = module.get<AuthorizationGuard>(AuthorizationGuard)
    reflector = module.get<Reflector>(Reflector)
    usersService = module.get(IUsersService)
  })
  // Restored, not reassigned, the same way machine-client.guard.spec.ts does
  const originalStaffClientId = process.env.LEGAL_GAZETTE_WEB_CLIENT_ID
  afterEach(() => {
    if (originalStaffClientId === undefined) {
      delete process.env.LEGAL_GAZETTE_WEB_CLIENT_ID
    } else {
      process.env.LEGAL_GAZETTE_WEB_CLIENT_ID = originalStaffClientId
    }
    jest.clearAllMocks()
  })
  // ==========================================
  // Case 1: No decorators - auth only
  // ==========================================
  describe('Case 1: No decorators (auth only)', () => {
    beforeEach(() => {
      jest.spyOn(reflector, 'getAllAndOverride').mockReturnValue(undefined)
    })
    it('should allow access without any checks', async () => {
      const context = createMockContext({ nationalId: '1234567890' })
      const result = await guard.canActivate(context)
      expect(result).toBe(true)
      expect(usersService.getUserByNationalId).not.toHaveBeenCalled()
    })
    it('should allow access even without user in request', async () => {
      const context = createMockContext(null)
      const result = await guard.canActivate(context)
      expect(result).toBe(true)
      expect(usersService.getUserByNationalId).not.toHaveBeenCalled()
    })
    it('should allow access with empty user object', async () => {
      const context = createMockContext({})
      const result = await guard.canActivate(context)
      expect(result).toBe(true)
      expect(usersService.getUserByNationalId).not.toHaveBeenCalled()
    })
    it('should not perform database lookup', async () => {
      const context = createMockContext({ nationalId: '1234567890' })
      await guard.canActivate(context)
      expect(usersService.getUserByNationalId).not.toHaveBeenCalled()
    })
  })
  // ==========================================
  // Case 2: @Scopes() only - scope check without user lookup
  // ==========================================
  describe('Case 2: @Scopes() only (scope check, no user lookup)', () => {
    const requiredScopes = ['@logbirtingablad.is/logbirtingabladid']
    beforeEach(() => {
      jest.spyOn(reflector, 'getAllAndOverride').mockImplementation((key) => {
        if (key === ADMIN_KEY) return undefined
        if (key === SCOPES_KEY) return requiredScopes
        return undefined
      })
    })
    it('should allow access when user has matching scope', async () => {
      const context = createMockContext({
        nationalId: '1234567890',
        scope: '@logbirtingablad.is/logbirtingabladid',
      })
      const result = await guard.canActivate(context)
      expect(result).toBe(true)
    })
    it('should allow access when user has matching scope among multiple', async () => {
      const context = createMockContext({
        nationalId: '1234567890',
        scope:
          '@dmr.is/some-other @logbirtingablad.is/logbirtingabladid @dmr.is/another',
      })
      const result = await guard.canActivate(context)
      expect(result).toBe(true)
    })
    it('should deny access when user scope does not match', async () => {
      const context = createMockContext({
        nationalId: '1234567890',
        scope: '@logbirtingablad.is/lg-application-web',
      })
      const result = await guard.canActivate(context)
      expect(result).toBe(false)
    })
    it('should deny access when user has no scope', async () => {
      const context = createMockContext({
        nationalId: '1234567890',
        scope: '',
      })
      const result = await guard.canActivate(context)
      expect(result).toBe(false)
    })
    it('should deny access when user scope is undefined', async () => {
      const context = createMockContext({
        nationalId: '1234567890',
      })
      const result = await guard.canActivate(context)
      expect(result).toBe(false)
    })
    it('should deny access when no user in request', async () => {
      const context = createMockContext(null)
      const result = await guard.canActivate(context)
      expect(result).toBe(false)
    })
    it('should NOT perform database lookup (optimization)', async () => {
      const context = createMockContext({
        nationalId: '1234567890',
        scope: '@logbirtingablad.is/logbirtingabladid',
      })
      await guard.canActivate(context)
      expect(usersService.getUserByNationalId).not.toHaveBeenCalled()
    })
    describe('with multiple required scopes', () => {
      beforeEach(() => {
        jest.spyOn(reflector, 'getAllAndOverride').mockImplementation((key) => {
          if (key === ADMIN_KEY) return undefined
          if (key === SCOPES_KEY)
            return [
              '@logbirtingablad.is/logbirtingabladid',
              '@logbirtingablad.is/lg-application-web',
            ]
          return undefined
        })
      })
      it('should allow when user has one of the required scopes', async () => {
        const context = createMockContext({
          nationalId: '1234567890',
          scope: '@logbirtingablad.is/lg-application-web',
        })
        const result = await guard.canActivate(context)
        expect(result).toBe(true)
      })
      it('should allow when user has both required scopes', async () => {
        const context = createMockContext({
          nationalId: '1234567890',
          scope:
            '@logbirtingablad.is/logbirtingabladid @logbirtingablad.is/lg-application-web',
        })
        const result = await guard.canActivate(context)
        expect(result).toBe(true)
      })
    })
  })
  // ==========================================
  // Case 3: @AdminAccess() only - admin check with user lookup
  // ==========================================
  describe('Case 3: @AdminAccess() only (admin check with user lookup)', () => {
    beforeEach(() => {
      jest.spyOn(reflector, 'getAllAndOverride').mockImplementation((key) => {
        if (key === ADMIN_KEY) return true
        if (key === SCOPES_KEY) return undefined
        return undefined
      })
    })
    describe('when user is admin (exists in database)', () => {
      it('should allow access', async () => {
        const context = createMockContext({ nationalId: '1234567890' })
        usersService.getUserByNationalId.mockResolvedValue(
          createMockUserDto('1234567890'),
        )
        const result = await guard.canActivate(context)
        expect(result).toBe(true)
      })
      it('should perform database lookup', async () => {
        const context = createMockContext({ nationalId: '1234567890' })
        usersService.getUserByNationalId.mockResolvedValue(
          createMockUserDto('1234567890'),
        )
        await guard.canActivate(context)
        expect(usersService.getUserByNationalId).toHaveBeenCalledWith(
          '1234567890',
          true,
        )
      })
      it('should allow access even without scopes', async () => {
        const context = createMockContext({
          nationalId: '1234567890',
          scope: '',
        })
        usersService.getUserByNationalId.mockResolvedValue(
          createMockUserDto('1234567890'),
        )
        const result = await guard.canActivate(context)
        expect(result).toBe(true)
      })
    })
    describe('when user is NOT admin', () => {
      it('should throw ForbiddenException when user not in database', async () => {
        const context = createMockContext({ nationalId: '1234567890' })
        // Service throws when user not found (findOneOrThrow behavior)
        usersService.getUserByNationalId.mockRejectedValue(userNotFoundError)
        await expect(guard.canActivate(context)).rejects.toThrow(
          ForbiddenException,
        )
      })
      it('should throw InternalServerErrorException on database error, not a refusal', async () => {
        const context = createMockContext({ nationalId: '1234567890' })
        usersService.getUserByNationalId.mockRejectedValue(
          new Error('Database connection error'),
        )
        await expect(guard.canActivate(context)).rejects.toThrow(
          InternalServerErrorException,
        )
      })
    })
    describe('when user has no nationalId', () => {
      it('should throw ForbiddenException with empty user', async () => {
        const context = createMockContext({})
        await expect(guard.canActivate(context)).rejects.toThrow(
          ForbiddenException,
        )
      })
      it('should throw ForbiddenException with null user', async () => {
        const context = createMockContext(null)
        await expect(guard.canActivate(context)).rejects.toThrow(
          ForbiddenException,
        )
      })
      it('should not perform database lookup when no nationalId', async () => {
        const context = createMockContext({})
        try {
          await guard.canActivate(context)
        } catch {
          // Expected to throw
        }
        expect(usersService.getUserByNationalId).not.toHaveBeenCalled()
      })
      // No lookup ran, so the log must not claim the admin table was checked;
      // the response is the same as for a missing admin row
      it.each([
        ['an empty user', {}],
        ['a null user', null],
      ])(
        'should log the missing nationalId, not a missing admin row, for %s',
        async (_, user) => {
          const context = createMockContext(user)
          await expect(guard.canActivate(context)).rejects.toThrow(
            new ForbiddenException('Admin access required'),
          )
          expect(logger.warn).toHaveBeenCalledTimes(1)
          expect(logger.warn).toHaveBeenCalledWith(
            'Admin access denied: No nationalId in request',
          )
        },
      )
      it('should log a missing admin row only after a lookup', async () => {
        const context = createMockContext({ nationalId: '1234567890' })
        usersService.getUserByNationalId.mockRejectedValue(userNotFoundError)
        await expect(guard.canActivate(context)).rejects.toThrow(
          new ForbiddenException('Admin access required'),
        )
        expect(logger.warn).toHaveBeenCalledTimes(1)
        expect(logger.warn).toHaveBeenCalledWith(
          'Admin access denied: User not in admin table',
          { nationalId: '1234567890' },
        )
      })
    })
  })
  // ==========================================
  // Case 4: @AdminAccess() + @Scopes() - OR logic
  // ==========================================
  describe('Case 4: @AdminAccess() + @Scopes() (OR logic)', () => {
    const requiredScopes = ['@logbirtingablad.is/lg-application-web']
    beforeEach(() => {
      jest.spyOn(reflector, 'getAllAndOverride').mockImplementation((key) => {
        if (key === ADMIN_KEY) return true
        if (key === SCOPES_KEY) return requiredScopes
        return undefined
      })
    })
    describe('when user is admin', () => {
      it('should allow access without scope check', async () => {
        const context = createMockContext({
          nationalId: '1234567890',
          scope: '', // No scopes
        })
        usersService.getUserByNationalId.mockResolvedValue(
          createMockUserDto('1234567890'),
        )
        const result = await guard.canActivate(context)
        expect(result).toBe(true)
      })
      it('should allow access even with non-matching scope', async () => {
        const context = createMockContext({
          nationalId: '1234567890',
          scope: '@logbirtingablad.is/logbirtingabladid', // Different scope
        })
        usersService.getUserByNationalId.mockResolvedValue(
          createMockUserDto('1234567890'),
        )
        const result = await guard.canActivate(context)
        expect(result).toBe(true)
      })
      it('should allow access with matching scope too', async () => {
        const context = createMockContext({
          nationalId: '1234567890',
          scope: '@logbirtingablad.is/lg-application-web',
        })
        usersService.getUserByNationalId.mockResolvedValue(
          createMockUserDto('1234567890'),
        )
        const result = await guard.canActivate(context)
        expect(result).toBe(true)
      })
    })
    describe('when user is NOT admin but has valid scope', () => {
      it('should allow access via scope (OR logic)', async () => {
        const context = createMockContext({
          nationalId: '1234567890',
          scope: '@logbirtingablad.is/lg-application-web',
        })
        usersService.getUserByNationalId.mockRejectedValue(userNotFoundError) // Not admin
        const result = await guard.canActivate(context)
        expect(result).toBe(true)
      })
      it('should allow access when admin lookup throws but scope matches', async () => {
        const context = createMockContext({
          nationalId: '1234567890',
          scope: '@logbirtingablad.is/lg-application-web',
        })
        usersService.getUserByNationalId.mockRejectedValue(userNotFoundError)
        const result = await guard.canActivate(context)
        expect(result).toBe(true)
      })
      it('should allow access when user has matching scope among multiple', async () => {
        const context = createMockContext({
          nationalId: '1234567890',
          scope:
            '@dmr.is/other @logbirtingablad.is/lg-application-web @dmr.is/another',
        })
        usersService.getUserByNationalId.mockRejectedValue(userNotFoundError)
        const result = await guard.canActivate(context)
        expect(result).toBe(true)
      })
    })
    describe('when user is NOT admin and has NO valid scope', () => {
      it('should throw ForbiddenException', async () => {
        const context = createMockContext({
          nationalId: '1234567890',
          scope: '@logbirtingablad.is/logbirtingabladid', // Wrong scope
        })
        usersService.getUserByNationalId.mockRejectedValue(userNotFoundError)
        await expect(guard.canActivate(context)).rejects.toThrow(
          ForbiddenException,
        )
      })
      it('should throw ForbiddenException with empty scope', async () => {
        const context = createMockContext({
          nationalId: '1234567890',
          scope: '',
        })
        usersService.getUserByNationalId.mockRejectedValue(userNotFoundError)
        await expect(guard.canActivate(context)).rejects.toThrow(
          ForbiddenException,
        )
      })
      it('should throw ForbiddenException with no scope', async () => {
        const context = createMockContext({
          nationalId: '1234567890',
        })
        usersService.getUserByNationalId.mockRejectedValue(userNotFoundError)
        await expect(guard.canActivate(context)).rejects.toThrow(
          ForbiddenException,
        )
      })
    })
    describe('when user has no nationalId', () => {
      it('should still allow if scope matches (edge case)', async () => {
        // This tests the scenario where a user might have a scope
        // but no nationalId (unlikely but possible with malformed tokens)
        const context = createMockContext({
          scope: '@logbirtingablad.is/lg-application-web',
        })
        const result = await guard.canActivate(context)
        expect(result).toBe(true)
        // Should not attempt admin lookup without nationalId
        expect(usersService.getUserByNationalId).not.toHaveBeenCalled()
      })
      it('should throw if no nationalId and scope does not match', async () => {
        const context = createMockContext({
          scope: '@logbirtingablad.is/logbirtingabladid', // Wrong scope
        })
        await expect(guard.canActivate(context)).rejects.toThrow(
          ForbiddenException,
        )
      })
    })
    describe('database lookup optimization', () => {
      it('should skip database lookup when scope matches (optimization)', async () => {
        const context = createMockContext({
          nationalId: '1234567890',
          scope: '@logbirtingablad.is/lg-application-web',
        })
        usersService.getUserByNationalId.mockRejectedValue(userNotFoundError)
        await guard.canActivate(context)
        expect(usersService.getUserByNationalId).toHaveBeenCalledTimes(0)
      })
      it('should call database lookup exactly once when scope does not match', async () => {
        const context = createMockContext({
          nationalId: '1234567890',
          scope: '@logbirtingablad.is/logbirtingabladid', // Wrong scope
        })
        usersService.getUserByNationalId.mockRejectedValue(userNotFoundError)
        try {
          await guard.canActivate(context)
        } catch {
          // Expected to throw
        }
        expect(usersService.getUserByNationalId).toHaveBeenCalledTimes(1)
      })
    })
  })
  // ==========================================
  // Mixed decorator scenarios
  // ==========================================
  describe('Mixed decorator scenarios', () => {
    describe('with multiple scopes in @Scopes() decorator', () => {
      beforeEach(() => {
        jest.spyOn(reflector, 'getAllAndOverride').mockImplementation((key) => {
          if (key === ADMIN_KEY) return true
          if (key === SCOPES_KEY)
            return [
              '@logbirtingablad.is/logbirtingabladid',
              '@logbirtingablad.is/lg-application-web',
            ]
          return undefined
        })
      })
      it('should allow admin with any scope', async () => {
        const context = createMockContext({
          nationalId: '1234567890',
          scope: '@dmr.is/unrelated-scope',
        })
        usersService.getUserByNationalId.mockResolvedValue(
          createMockUserDto('1234567890'),
        )
        const result = await guard.canActivate(context)
        expect(result).toBe(true)
      })
      it('should allow non-admin with first matching scope', async () => {
        const context = createMockContext({
          nationalId: '1234567890',
          scope: '@logbirtingablad.is/logbirtingabladid',
        })
        usersService.getUserByNationalId.mockRejectedValue(userNotFoundError)
        const result = await guard.canActivate(context)
        expect(result).toBe(true)
      })
      it('should allow non-admin with second matching scope', async () => {
        const context = createMockContext({
          nationalId: '1234567890',
          scope: '@logbirtingablad.is/lg-application-web',
        })
        usersService.getUserByNationalId.mockRejectedValue(userNotFoundError)
        const result = await guard.canActivate(context)
        expect(result).toBe(true)
      })
      it('should deny non-admin without any matching scope', async () => {
        const context = createMockContext({
          nationalId: '1234567890',
          scope: '@dmr.is/some-other-scope',
        })
        usersService.getUserByNationalId.mockRejectedValue(userNotFoundError)
        await expect(guard.canActivate(context)).rejects.toThrow(
          ForbiddenException,
        )
      })
    })
  })
  // ==========================================
  // Error message tests
  // ==========================================
  describe('Error messages', () => {
    it('should throw ForbiddenException with "Admin access required" message', async () => {
      jest.spyOn(reflector, 'getAllAndOverride').mockImplementation((key) => {
        if (key === ADMIN_KEY) return true
        if (key === SCOPES_KEY) return undefined
        return undefined
      })
      const context = createMockContext({ nationalId: '1234567890' })
      usersService.getUserByNationalId.mockRejectedValue(userNotFoundError)
      await expect(guard.canActivate(context)).rejects.toThrow(
        'Admin access required',
      )
    })
  })
  // ==========================================
  // Edge cases
  // ==========================================
  describe('Edge cases', () => {
    it('should handle undefined scope gracefully', async () => {
      jest.spyOn(reflector, 'getAllAndOverride').mockImplementation((key) => {
        if (key === ADMIN_KEY) return false
        if (key === SCOPES_KEY) return ['@logbirtingablad.is/logbirtingabladid']
        return undefined
      })
      const context = createMockContext({
        nationalId: '1234567890',
        scope: undefined,
      })
      const result = await guard.canActivate(context)
      expect(result).toBe(false)
    })
    it('should handle empty scopes array from reflector', async () => {
      jest.spyOn(reflector, 'getAllAndOverride').mockImplementation((key) => {
        if (key === ADMIN_KEY) return false
        if (key === SCOPES_KEY) return []
        return undefined
      })
      const context = createMockContext({ nationalId: '1234567890' })
      const result = await guard.canActivate(context)
      // Empty scopes array is treated as "no scopes required"
      expect(result).toBe(true)
    })
    it('should handle whitespace-only scope string', async () => {
      jest.spyOn(reflector, 'getAllAndOverride').mockImplementation((key) => {
        if (key === ADMIN_KEY) return false
        if (key === SCOPES_KEY) return ['@logbirtingablad.is/logbirtingabladid']
        return undefined
      })
      const context = createMockContext({
        nationalId: '1234567890',
        scope: '   ',
      })
      const result = await guard.canActivate(context)
      expect(result).toBe(false)
    })
  })
  // ==========================================
  // Staff token surface
  // ==========================================
  describe('Staff token surface on @AdminAccess()', () => {
    const adminOnly = () =>
      jest.spyOn(reflector, 'getAllAndOverride').mockImplementation((key) => {
        if (key === ADMIN_KEY) return true
        return undefined
      })

    it('should refuse a token issued to another client, without a lookup', async () => {
      adminOnly()
      const context = createMockContext({
        nationalId: '1234567890',
        aud: '@other.is/client',
      })
      usersService.getUserByNationalId.mockResolvedValue(createMockUserDto())
      await expect(guard.canActivate(context)).rejects.toThrow(
        ForbiddenException,
      )
      expect(usersService.getUserByNationalId).not.toHaveBeenCalled()
    })

    it('should refuse a token with no aud', async () => {
      adminOnly()
      const context = createMockContext({
        nationalId: '1234567890',
        aud: undefined,
      })
      usersService.getUserByNationalId.mockResolvedValue(createMockUserDto())
      await expect(guard.canActivate(context)).rejects.toThrow(
        ForbiddenException,
      )
      expect(usersService.getUserByNationalId).not.toHaveBeenCalled()
    })

    it('should accept an aud array that contains legal-gazette-web', async () => {
      adminOnly()
      const context = createMockContext({
        nationalId: '1234567890',
        aud: ['@other.is/client', STAFF_CLIENT_ID],
      })
      usersService.getUserByNationalId.mockResolvedValue(createMockUserDto())
      await expect(guard.canActivate(context)).resolves.toBe(true)
    })

    it('should refuse an aud array without legal-gazette-web, without a lookup', async () => {
      adminOnly()
      const context = createMockContext({
        nationalId: '1234567890',
        aud: ['@other.is/client', `${STAFF_CLIENT_ID}-other`],
      })
      usersService.getUserByNationalId.mockResolvedValue(createMockUserDto())
      await expect(guard.canActivate(context)).rejects.toThrow(
        ForbiddenException,
      )
      expect(usersService.getUserByNationalId).not.toHaveBeenCalled()
    })

    it.each([
      ['a number', 42],
      ['an object', { client: STAFF_CLIENT_ID }],
      ['an array of non-strings', [42, null]],
    ])('should refuse an aud that is %s, without a lookup', async (_, aud) => {
      adminOnly()
      const context = createMockContext({ nationalId: '1234567890', aud })
      usersService.getUserByNationalId.mockResolvedValue(createMockUserDto())
      await expect(guard.canActivate(context)).rejects.toThrow(
        ForbiddenException,
      )
      expect(usersService.getUserByNationalId).not.toHaveBeenCalled()
    })

    it.each([
      ['an extension', `${STAFF_CLIENT_ID}-other`],
      ['a prefix', STAFF_CLIENT_ID.slice(0, -1)],
      ['a different case', STAFF_CLIENT_ID.toUpperCase()],
    ])('should refuse an aud that is %s of the client id', async (_, aud) => {
      adminOnly()
      const context = createMockContext({ nationalId: '1234567890', aud })
      usersService.getUserByNationalId.mockResolvedValue(createMockUserDto())
      await expect(guard.canActivate(context)).rejects.toThrow(
        ForbiddenException,
      )
      expect(usersService.getUserByNationalId).not.toHaveBeenCalled()
    })

    it('should accept an azp and client_id that name legal-gazette-web', async () => {
      adminOnly()
      const context = createMockContext({
        nationalId: '1234567890',
        azp: STAFF_CLIENT_ID,
        client_id: STAFF_CLIENT_ID,
      })
      usersService.getUserByNationalId.mockResolvedValue(createMockUserDto())
      await expect(guard.canActivate(context)).resolves.toBe(true)
    })

    it.each(['azp', 'client_id'])(
      'should refuse a %s naming another client, even with a matching aud',
      async (claim) => {
        adminOnly()
        const context = createMockContext({
          nationalId: '1234567890',
          aud: [STAFF_CLIENT_ID, '@other.is/client'],
          [claim]: '@other.is/client',
        })
        usersService.getUserByNationalId.mockResolvedValue(createMockUserDto())
        await expect(guard.canActivate(context)).rejects.toThrow(
          ForbiddenException,
        )
        expect(usersService.getUserByNationalId).not.toHaveBeenCalled()
      },
    )

    // Present means checked: a falsy or non-string value that is not exactly
    // the client id is refused, not skipped
    it.each(
      ['azp', 'client_id'].flatMap((claim) =>
        [
          ['an empty string', ''],
          ['null', null],
          ['0', 0],
          ['a number', 42],
          ['an array of the client id', [STAFF_CLIENT_ID]],
        ].map(([label, value]) => [claim, label, value] as const),
      ),
    )(
      'should refuse a %s that is %s, without a lookup',
      async (claim, _, value) => {
        adminOnly()
        const context = createMockContext({
          nationalId: '1234567890',
          [claim]: value,
        })
        usersService.getUserByNationalId.mockResolvedValue(createMockUserDto())
        await expect(guard.canActivate(context)).rejects.toThrow(
          ForbiddenException,
        )
        expect(usersService.getUserByNationalId).not.toHaveBeenCalled()
      },
    )

    // TokenJwtAuthGuard always sets the actor key, to undefined when the token
    // has none, so a key-presence check would refuse every staff member
    it('should accept the actor: undefined that TokenJwtAuthGuard always sets', async () => {
      adminOnly()
      const context = createMockContext({
        nationalId: '1234567890',
        actor: undefined,
      })
      usersService.getUserByNationalId.mockResolvedValue(createMockUserDto())
      await expect(guard.canActivate(context)).resolves.toBe(true)
    })

    it('should refuse any actor that is present, even an empty object', async () => {
      adminOnly()
      const context = createMockContext({ nationalId: '1234567890', actor: {} })
      usersService.getUserByNationalId.mockResolvedValue(createMockUserDto())
      await expect(guard.canActivate(context)).rejects.toThrow(
        ForbiddenException,
      )
      expect(usersService.getUserByNationalId).not.toHaveBeenCalled()
    })

    it('should not split a string aud on spaces', async () => {
      adminOnly()
      const context = createMockContext({
        nationalId: '1234567890',
        aud: `@other.is/client ${STAFF_CLIENT_ID}`,
      })
      usersService.getUserByNationalId.mockResolvedValue(createMockUserDto())
      await expect(guard.canActivate(context)).rejects.toThrow(
        ForbiddenException,
      )
      expect(usersService.getUserByNationalId).not.toHaveBeenCalled()
    })

    it('should log the route without its query string', async () => {
      adminOnly()
      const context = createMockContext(
        { nationalId: '1234567890', aud: '@other.is/client' },
        { method: 'GET', path: '/api/v1/users', url: '/api/v1/users?q=secret' },
      )
      await expect(guard.canActivate(context)).rejects.toThrow(
        ForbiddenException,
      )
      // Once, from the token check: not again as a missing admin row
      expect(logger.warn).toHaveBeenCalledTimes(1)
      expect(logger.warn).toHaveBeenCalledWith(
        expect.any(String),
        expect.objectContaining({ route: 'GET /api/v1/users' }),
      )
    })

    it('should ignore surrounding whitespace in LEGAL_GAZETTE_WEB_CLIENT_ID', async () => {
      adminOnly()
      process.env.LEGAL_GAZETTE_WEB_CLIENT_ID = `${STAFF_CLIENT_ID}\n`
      const context = createMockContext({ nationalId: '1234567890' })
      usersService.getUserByNationalId.mockResolvedValue(createMockUserDto())
      await expect(guard.canActivate(context)).resolves.toBe(true)
    })

    it('should refuse a delegated session, even for a staff member', async () => {
      adminOnly()
      const context = createMockContext({
        nationalId: '1234567890',
        actor: { nationalId: '0987654321' },
      })
      usersService.getUserByNationalId.mockResolvedValue(createMockUserDto())
      await expect(guard.canActivate(context)).rejects.toThrow(
        ForbiddenException,
      )
      expect(usersService.getUserByNationalId).not.toHaveBeenCalled()
    })

    it('should fail closed with a 500 when LEGAL_GAZETTE_WEB_CLIENT_ID is unset', async () => {
      adminOnly()
      delete process.env.LEGAL_GAZETTE_WEB_CLIENT_ID
      const context = createMockContext({ nationalId: '1234567890' })
      usersService.getUserByNationalId.mockResolvedValue(createMockUserDto())
      await expect(guard.canActivate(context)).rejects.toThrow(
        InternalServerErrorException,
      )
    })

    it('should still allow a scope match on a mixed route from another client', async () => {
      jest.spyOn(reflector, 'getAllAndOverride').mockImplementation((key) => {
        if (key === ADMIN_KEY) return true
        if (key === SCOPES_KEY)
          return ['@logbirtingablad.is/lg-application-web']
        return undefined
      })
      const context = createMockContext({
        nationalId: '1234567890',
        aud: '@logbirtingablad.is/application-web',
        scope: '@logbirtingablad.is/lg-application-web',
      })
      await expect(guard.canActivate(context)).resolves.toBe(true)
    })

    it('should refuse another client on a mixed route without the scope, without a lookup', async () => {
      jest.spyOn(reflector, 'getAllAndOverride').mockImplementation((key) => {
        if (key === ADMIN_KEY) return true
        if (key === SCOPES_KEY)
          return ['@logbirtingablad.is/lg-application-web']
        return undefined
      })
      const context = createMockContext({
        nationalId: '1234567890',
        aud: '@logbirtingablad.is/application-web',
        scope: '@other.is/scope',
      })
      usersService.getUserByNationalId.mockResolvedValue(createMockUserDto())
      await expect(guard.canActivate(context)).rejects.toThrow(
        ForbiddenException,
      )
      expect(usersService.getUserByNationalId).not.toHaveBeenCalled()
    })

    it('should leave scope-only routes working with LEGAL_GAZETTE_WEB_CLIENT_ID unset', async () => {
      jest.spyOn(reflector, 'getAllAndOverride').mockImplementation((key) => {
        if (key === SCOPES_KEY)
          return ['@logbirtingablad.is/lg-application-web']
        return undefined
      })
      delete process.env.LEGAL_GAZETTE_WEB_CLIENT_ID
      const context = createMockContext({
        nationalId: '1234567890',
        aud: '@logbirtingablad.is/application-web',
        scope: '@logbirtingablad.is/lg-application-web',
      })
      await expect(guard.canActivate(context)).resolves.toBe(true)
    })

    describe('mixed route with LEGAL_GAZETTE_WEB_CLIENT_ID unset', () => {
      const mixed = () =>
        jest.spyOn(reflector, 'getAllAndOverride').mockImplementation((key) => {
          if (key === ADMIN_KEY) return true
          if (key === SCOPES_KEY)
            return ['@logbirtingablad.is/lg-application-web']
          return undefined
        })

      beforeEach(() => {
        delete process.env.LEGAL_GAZETTE_WEB_CLIENT_ID
      })

      it('should still allow a scope match', async () => {
        mixed()
        const context = createMockContext({
          nationalId: '1234567890',
          scope: '@logbirtingablad.is/lg-application-web',
        })
        await expect(guard.canActivate(context)).resolves.toBe(true)
      })

      it('should fail closed with a 500 on a scope miss', async () => {
        mixed()
        const context = createMockContext({
          nationalId: '1234567890',
          scope: '@other.is/scope',
        })
        await expect(guard.canActivate(context)).rejects.toThrow(
          InternalServerErrorException,
        )
        expect(usersService.getUserByNationalId).not.toHaveBeenCalled()
      })
    })
  })
})
