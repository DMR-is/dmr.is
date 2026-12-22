import {
  ExecutionContext,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common'
import { Reflector } from '@nestjs/core'
import { Test, TestingModule } from '@nestjs/testing'

import { UserContext } from '#lg-api/core/context/user/user.context'
import { ADMIN_KEY } from '#lg-api/core/decorators/admin.decorator'
import { AuthorizationGuard } from '#lg-api/core/guards/authorization.guard'
import { SCOPES_KEY } from '#lg-api/core/guards/scope-guards/scopes.decorator'
import { asStaffToken } from '#lg-api/core/guards/token-surface/staff-token.testing'
import { UserDto } from '#lg-api/models/users.model'
import { IUsersService } from '#lg-api/modules/users/users.service.interface'

import { AdvertPublicationController } from './publication.controller'
// Test constants
const ADMIN_NATIONAL_ID = '1234567890'
const PUBLIC_WEB_NATIONAL_ID = '0987654321'
const APPLICATION_WEB_NATIONAL_ID = '1122334455'
const RANDOM_NATIONAL_ID = '5566778899'
interface MockUser {
  nationalId?: string
  scope?: string
  aud?: string
}
// User factories
const createAdminUser = (): MockUser => ({
  nationalId: ADMIN_NATIONAL_ID,
  scope: '',
})
const createPublicWebUser = (): MockUser => ({
  nationalId: PUBLIC_WEB_NATIONAL_ID,
  scope: '@logbirtingablad.is/logbirtingabladid',
})
const createApplicationWebUser = (): MockUser => ({
  nationalId: APPLICATION_WEB_NATIONAL_ID,
  scope: '@logbirtingablad.is/lg-application-web',
})
const createRandomScopeUser = (): MockUser => ({
  nationalId: RANDOM_NATIONAL_ID,
  scope: '@dmr.is/other-scope',
})
// Helper to create a mock UserDto (admin users exist in DB)
const createMockUserDto = (nationalId: string): UserDto => ({
  id: 'user-123',
  nationalId,
  name: 'Admin User',
  email: 'admin@test.com',
  phone: '1234567',
  isActive: true,
})
describe('AdvertPublicationController - Guard Authorization', () => {
  let authorizationGuard: AuthorizationGuard
  let reflector: Reflector
  let usersService: jest.Mocked<IUsersService>
  // Helper to create mock ExecutionContext with REAL controller method reference
  const createMockContext = (
    user: MockUser | null,
    methodName: keyof AdvertPublicationController,
  ): ExecutionContext => {
    // A legal-gazette-web token unless the test sets `aud`
    const mockRequest = { user: user && asStaffToken(user) }
    return {
      switchToHttp: () => ({
        getRequest: () => mockRequest,
      }),
      // Use the ACTUAL controller method so Reflector reads real decorators
      getHandler: () =>
        AdvertPublicationController.prototype[
          methodName
        ] as unknown as () => void,
      getClass: () => AdvertPublicationController,
    } as unknown as ExecutionContext
  }
  beforeEach(async () => {
    const mockUsersService = {
      getUserByNationalId: jest
        .fn()
        .mockImplementation((nationalId: string) => {
          // Only admin user exists in the database
          if (nationalId === ADMIN_NATIONAL_ID) {
            return Promise.resolve(createMockUserDto(nationalId))
          }
          // All other users are not found, as findOneOrThrow does (not admins)
          throw new NotFoundException('User not found')
        }),
      getEmployees: jest.fn(),
    }
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AuthorizationGuard,
        Reflector, // Use REAL Reflector to read actual decorators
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
    authorizationGuard = module.get<AuthorizationGuard>(AuthorizationGuard)
    reflector = module.get<Reflector>(Reflector)
    usersService = module.get(IUsersService)
  })
  afterEach(() => {
    jest.clearAllMocks()
  })
  // =============================================================================
  // Verify decorator configuration on controller methods
  // =============================================================================
  describe('Decorator configuration verification', () => {
    it('getPublishedPublications should have @PublicWebScopes()', () => {
      const scopes = reflector.getAllAndOverride<string[]>(SCOPES_KEY, [
        AdvertPublicationController.prototype.getPublishedPublications,
        AdvertPublicationController,
      ])
      expect(scopes).toEqual(['@logbirtingablad.is/logbirtingabladid'])
    })
    it('getPublicationById should have @PublicOrApplicationWebScopes()', () => {
      const scopes = reflector.getAllAndOverride<string[]>(SCOPES_KEY, [
        AdvertPublicationController.prototype.getPublicationById,
        AdvertPublicationController,
      ])
      expect(scopes).toEqual([
        '@logbirtingablad.is/logbirtingabladid',
        '@logbirtingablad.is/lg-application-web',
      ])
    })
    it('getPublicationById should have @AdminAccess()', () => {
      const isAdminAccess = reflector.getAllAndOverride<boolean>(ADMIN_KEY, [
        AdvertPublicationController.prototype.getPublicationById,
        AdvertPublicationController,
      ])
      expect(isAdminAccess).toBe(true)
    })
    it('createAdvertPublication should have @AdminAccess()', () => {
      const isAdminAccess = reflector.getAllAndOverride<boolean>(ADMIN_KEY, [
        AdvertPublicationController.prototype.createAdvertPublication,
        AdvertPublicationController,
      ])
      expect(isAdminAccess).toBe(true)
    })
    it('createAdvertPublication should NOT have scope decorators', () => {
      const scopes = reflector.getAllAndOverride<string[]>(SCOPES_KEY, [
        AdvertPublicationController.prototype.createAdvertPublication,
        AdvertPublicationController,
      ])
      expect(scopes).toBeUndefined()
    })
    // Removed: publishAdvertPublication (no longer exists)
    it('updatePublication should have @AdminAccess()', () => {
      const isAdminAccess = reflector.getAllAndOverride<boolean>(ADMIN_KEY, [
        AdvertPublicationController.prototype.updatePublication,
        AdvertPublicationController,
      ])
      expect(isAdminAccess).toBe(true)
    })
    it('deletePublication should have @AdminAccess()', () => {
      const isAdminAccess = reflector.getAllAndOverride<boolean>(ADMIN_KEY, [
        AdvertPublicationController.prototype.deletePublication,
        AdvertPublicationController,
      ])
      expect(isAdminAccess).toBe(true)
    })
  })
  // =============================================================================
  // getPublicationById - @AdminAccess() + @PublicOrApplicationWebScopes()
  // Expected: Admin users OR (Public-web OR Application-web) users can access
  // =============================================================================
  describe('getPublicationById - @AdminAccess() + @PublicOrApplicationWebScopes()', () => {
    it('should ALLOW admin users (via @AdminAccess)', async () => {
      const context = createMockContext(createAdminUser(), 'getPublicationById')
      const result = await authorizationGuard.canActivate(context)
      expect(result).toBe(true)
      expect(usersService.getUserByNationalId).toHaveBeenCalledWith(
        ADMIN_NATIONAL_ID,
        true,
      )
    })
    it('should ALLOW public-web users (via scope)', async () => {
      const context = createMockContext(
        createPublicWebUser(),
        'getPublicationById',
      )
      const result = await authorizationGuard.canActivate(context)
      expect(result).toBe(true)
      // No getUserByNationalId call - scope check is sufficient (optimization)
      expect(usersService.getUserByNationalId).not.toHaveBeenCalled()
    })
    it('should ALLOW application-web users (via scope)', async () => {
      const context = createMockContext(
        createApplicationWebUser(),
        'getPublicationById',
      )
      const result = await authorizationGuard.canActivate(context)
      expect(result).toBe(true)
      // No getUserByNationalId call - scope check is sufficient (optimization)
      expect(usersService.getUserByNationalId).not.toHaveBeenCalled()
    })
    it('should DENY users with random/invalid scope (not admin, not valid scope)', async () => {
      const context = createMockContext(
        createRandomScopeUser(),
        'getPublicationById',
      )
      await expect(authorizationGuard.canActivate(context)).rejects.toThrow(
        'Admin access required',
      )
    })
    it('should DENY unauthenticated requests', async () => {
      const context = createMockContext(null, 'getPublicationById')
      await expect(authorizationGuard.canActivate(context)).rejects.toThrow(
        'Admin access required',
      )
    })
  })
  // =============================================================================
  // getPublishedPublications - @PublicWebScopes() (no @AdminAccess)
  // Expected: Only public-web users can access
  // =============================================================================
  describe('getPublishedPublications - @PublicWebScopes()', () => {
    describe('ScopesGuard', () => {
      it('should ALLOW public-web users', async () => {
        const context = createMockContext(
          createPublicWebUser(),
          'getPublishedPublications',
        )
        const result = await authorizationGuard.canActivate(context)
        expect(result).toBe(true)
      })
      it('should DENY application-web users', async () => {
        const context = createMockContext(
          createApplicationWebUser(),
          'getPublishedPublications',
        )
        const result = await authorizationGuard.canActivate(context)
        expect(result).toBe(false)
      })
      it('should DENY admin users without scope', async () => {
        const context = createMockContext(
          createAdminUser(),
          'getPublishedPublications',
        )
        const result = await authorizationGuard.canActivate(context)
        expect(result).toBe(false)
      })
    })
  })
  // =============================================================================
  // createAdvertPublication - @AdminAccess() (no scope decorator)
  // Expected: Only admin users can access
  // =============================================================================
  describe('createAdvertPublication - @AdminAccess()', () => {
    describe('ScopesGuard', () => {
      it('should ALLOW access (no scope decorator)', async () => {
        const context = createMockContext(
          createAdminUser(),
          'createAdvertPublication',
        )
        const result = await authorizationGuard.canActivate(context)
        expect(result).toBe(true)
      })
    })
    describe('AdminGuard', () => {
      it('should ALLOW admin users', async () => {
        const context = createMockContext(
          createAdminUser(),
          'createAdvertPublication',
        )
        const result = await authorizationGuard.canActivate(context)
        expect(result).toBe(true)
        expect(usersService.getUserByNationalId).toHaveBeenCalledWith(
          ADMIN_NATIONAL_ID,
          true,
        )
      })
      it('should DENY public-web users (not in UserModel)', async () => {
        const context = createMockContext(
          createPublicWebUser(),
          'createAdvertPublication',
        )
        await expect(authorizationGuard.canActivate(context)).rejects.toThrow()
      })
      it('should DENY application-web users (not in UserModel)', async () => {
        const context = createMockContext(
          createApplicationWebUser(),
          'createAdvertPublication',
        )
        await expect(authorizationGuard.canActivate(context)).rejects.toThrow()
      })
      it('should DENY unauthenticated requests', async () => {
        const context = createMockContext(null, 'createAdvertPublication')
        await expect(authorizationGuard.canActivate(context)).rejects.toThrow()
      })
    })
  })
  // =============================================================================
  // Combined guard chain tests - simulating actual request flow
  // =============================================================================
  describe('createAdvertPublication - staff token surface', () => {
    it('should DENY an admin whose token was issued to another client', async () => {
      const context = createMockContext(
        { ...createAdminUser(), aud: '@logbirtingablad.is/application-web' },
        'createAdvertPublication',
      )
      await expect(authorizationGuard.canActivate(context)).rejects.toThrow(
        ForbiddenException,
      )
      expect(usersService.getUserByNationalId).not.toHaveBeenCalled()
    })
  })
  describe('Combined guard chain simulation', () => {
    /**
     * Simulates the guard chain: TokenJwtAuthGuard -> ScopesGuard -> AdminGuard
     */
    const simulateGuardChain = async (
      user: MockUser | null,
      methodName: keyof AdvertPublicationController,
    ): Promise<{
      allowed: boolean
      deniedBy?: string
    }> => {
      const context = createMockContext(user, methodName)
      // 1. TokenJwtAuthGuard - checks if user exists
      if (!user) {
        return { allowed: false, deniedBy: 'TokenJwtAuthGuard' }
      }
      // 2. ScopesGuard - checks scope decorators
      const scopesResult = await authorizationGuard.canActivate(context)
      if (!scopesResult) {
        return { allowed: false, deniedBy: 'ScopesGuard' }
      }
      // 3. AdminGuard - checks @AdminAccess decorator
      try {
        const adminResult = await authorizationGuard.canActivate(context)
        if (!adminResult) {
          return { allowed: false, deniedBy: 'AdminGuard' }
        }
      } catch {
        return { allowed: false, deniedBy: 'AdminGuard' }
      }
      return { allowed: true }
    }
    describe('getPublicationById (scope-only endpoint)', () => {
      it('public-web user should pass (via scope)', async () => {
        const result = await simulateGuardChain(
          createPublicWebUser(),
          'getPublicationById',
        )
        expect(result).toEqual({ allowed: true })
      })
      it('application-web user should pass (via scope)', async () => {
        const result = await simulateGuardChain(
          createApplicationWebUser(),
          'getPublicationById',
        )
        expect(result).toEqual({ allowed: true })
      })
      it('admin user should pass (via @AdminAccess)', async () => {
        const result = await simulateGuardChain(
          createAdminUser(),
          'getPublicationById',
        )
        expect(result).toEqual({ allowed: true })
      })
      it('user with invalid scope should be denied by AdminGuard', async () => {
        await expect(
          simulateGuardChain(createRandomScopeUser(), 'getPublicationById'),
        ).rejects.toThrow('Admin access required')
      })
    })
    describe('createAdvertPublication (admin-only endpoint)', () => {
      it('admin user should pass', async () => {
        const result = await simulateGuardChain(
          createAdminUser(),
          'createAdvertPublication',
        )
        expect(result).toEqual({ allowed: true })
      })
      it('public-web user should be denied by AdminGuard', async () => {
        await expect(
          simulateGuardChain(createPublicWebUser(), 'createAdvertPublication'),
        ).rejects.toThrow()
      })
      it('application-web user should be denied by AdminGuard', async () => {
        await expect(
          simulateGuardChain(
            createApplicationWebUser(),
            'createAdvertPublication',
          ),
        ).rejects.toThrow()
      })
      it('unauthenticated should be denied by TokenJwtAuthGuard', async () => {
        const result = await simulateGuardChain(null, 'createAdvertPublication')
        expect(result).toEqual({
          allowed: false,
          deniedBy: 'TokenJwtAuthGuard',
        })
      })
    })
  })
})
