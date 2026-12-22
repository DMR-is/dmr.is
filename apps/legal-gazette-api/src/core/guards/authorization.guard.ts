import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Inject,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common'
import { Reflector } from '@nestjs/core'

import { getLogger } from '@dmr.is/logging'

import { UserContext } from '../context/user/user.context'
import { ADMIN_KEY } from '../decorators/admin.decorator'
import { SCOPES_KEY } from './scope-guards/scopes.decorator'
import {
  ADMIN_ACCESS_REQUIRED,
  assertStaffToken,
} from './token-surface/token-surface'
import { scopeValues } from './claim-values'

import { UserDto } from '#lg-api/models/users.model'
import { IUsersService } from '#lg-api/modules/users/users.service.interface'

const logger = getLogger('AuthorizationGuard')

/**
 * Unified authorization guard that handles both scope-based and admin-based access control.
 *
 * This guard consolidates the functionality of ScopesGuard and AdminGuard into a single
 * guard that is applied after TokenJwtAuthGuard. It handles authorization based on
 * decorator combinations:
 *
 * | Decorators                    | User Lookup? | Access Logic           |
 * |-------------------------------|--------------|------------------------|
 * | None                          | ❌ No        | Allow (auth only)      |
 * | `@Scopes()` only              | ❌ No        | Check scope            |
 * | `@AdminAccess()` only           | ✅ Yes       | Check admin            |
 * | `@AdminAccess()` + `@Scopes()`  | ⚡ Conditional | Admin OR scope         |
 *
 * ## Key Optimizations:
 * - **No unnecessary database lookups**: Only performs user lookup when `@AdminAccess()` is present
 * - **OR logic for mixed access**: When both decorators present, scope check happens first (cheap), admin lookup only if scope check fails
 * - **Single guard in chain**: Simplifies controller guard configuration
 *
 * ## Admin check
 * The admin check first requires an id_token issued to legal-gazette-web
 * (`aud` = `LEGAL_GAZETTE_WEB_CLIENT_ID`, and `azp` / `client_id` when present)
 * with no `actor`, so a token from another IDS client or a delegated session
 * never reaches the user lookup.
 * See `token-surface.ts`.
 *
 * ## Usage:
 *
 * @example
 * ```typescript
 * // Auth only - no decorators, allows any authenticated user
 * @UseGuards(TokenJwtAuthGuard, AuthorizationGuard)
 * @Controller('public')
 * export class PublicController { ... }
 *
 * // Scope-only - no user lookup, just checks scope in JWT
 * @UseGuards(TokenJwtAuthGuard, AuthorizationGuard)
 * @PublicWebScopes()  // Sets @Scopes(['@logbirtingablad.is/logbirtingabladid'])
 * @Controller('public')
 * export class PublicController { ... }
 *
 * // Admin-only - requires a legal-gazette-web token and a user in UserModel table
 * @UseGuards(TokenJwtAuthGuard, AuthorizationGuard)
 * @AdminAccess()
 * @Controller('admin')
 * export class AdminController { ... }
 *
 * // Mixed access (admin OR scope) - scope users bypass admin check (optimization)
 * @UseGuards(TokenJwtAuthGuard, AuthorizationGuard)
 * @AdminAccess()
 * @ApplicationWebScopes()
 * @Controller('shared')
 * export class SharedController {
 *   // Method with different scope requirement
 *   @PublicWebScopes()
 *   getPublicData() { ... }
 * }
 * ```
 */
@Injectable()
export class AuthorizationGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly userContext: UserContext,
    @Inject(IUsersService) private readonly usersService: IUsersService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    // Check for decorators on handler (method) and class
    const requiresAdmin = this.reflector.getAllAndOverride<boolean>(ADMIN_KEY, [
      context.getHandler(),
      context.getClass(),
    ])

    const request = context.switchToHttp().getRequest()
    const user = request.user

    const requiredScopes = this.reflector.getAllAndOverride<string[]>(
      SCOPES_KEY,
      [context.getHandler(), context.getClass()],
    )

    // Case 1: No decorators - allow access (auth only)
    if (!requiresAdmin && !requiredScopes?.length) {
      logger.debug('No authorization decorators, allowing authenticated access')

      this.userContext.user = user

      return true
    }

    // Case 2: @Scopes() only - check scope without user lookup
    if (!requiresAdmin && requiredScopes?.length) {
      return this.checkScopes(user, requiredScopes)
    }

    // Case 3 & 4: @AdminAccess() present
    // Optimization: If scopes are also present, check scope first (cheap operation)
    if (requiredScopes?.length) {
      // Case 4: Both @AdminAccess() and @Scopes()
      const hasValidScope = this.hasMatchingScope(user, requiredScopes)

      if (hasValidScope) {
        logger.debug('Access granted via scope (admin check skipped)', {
          nationalId: user?.nationalId,
          matchedScopes: this.getMatchingScopes(user, requiredScopes),
        })

        // populating the actor context
        this.userContext.user = user

        return true
      }

      // Scope check failed, fall through to admin check
    }

    // Identity, then token, then admin row. A user with no nationalId skips
    // both and is refused below. The token check is outside the try so its
    // refusal (403, logged with its reason) is not logged again as a missing
    // admin row. The route is the matched pattern or the path, never the
    // query string.
    if (!user?.nationalId) {
      logger.debug('Admin check skipped: No nationalId in request')
    } else {
      assertStaffToken(
        user,
        `${request.method} ${request.route?.path ?? request.path}`,
      )

      // Check admin access (expensive database lookup)
      try {
        const adminUser = await this.checkAdminAccess(user.nationalId)

        request.user = {
          ...request.user,
          adminUserId: adminUser.id,
        }

        logger.debug('Admin access granted', {
          nationalId: user.nationalId,
        })

        this.userContext.user = request.user

        return true
      } catch (error) {
        // A lookup failure is an outage, not a refusal, so it must not become a 403
        if (!(error instanceof ForbiddenException)) {
          throw error
        }
      }
    }

    // Access denied - neither admin nor valid scope
    if (requiredScopes?.length) {
      // Case 4: Both decorators present, both checks failed
      logger.warn('Access denied: User not admin and no valid scope', {
        nationalId: user?.nationalId,
        requiredScopes,
      })
    } else if (!user?.nationalId) {
      // Case 3: Admin only, no identity, so no lookup ran
      logger.warn('Admin access denied: No nationalId in request')
    } else {
      // Case 3: Admin only, admin check failed
      logger.warn('Admin access denied: User not in admin table', {
        nationalId: user.nationalId,
      })
    }

    throw new ForbiddenException(ADMIN_ACCESS_REQUIRED)
  }

  /**
   * Check if user has valid scopes (no admin check).
   * Used when only @Scopes() decorator is present.
   */
  private checkScopes(
    user: { scope?: unknown; nationalId?: string } | undefined,
    requiredScopes: string[],
  ): boolean {
    if (!user) {
      logger.warn('Scope check failed: No user in request')
      return false
    }

    const hasScope = this.hasMatchingScope(user, requiredScopes)

    if (!hasScope) {
      logger.warn('Scope check failed: Missing required scope', {
        nationalId: user.nationalId,
        requiredScopes,
        userScopes: scopeValues(user.scope),
      })
      return false
    }

    logger.debug('Scope check passed', {
      nationalId: user.nationalId,
      matchedScopes: this.getMatchingScopes(user, requiredScopes),
    })
    return true
  }

  /**
   * Look the nationalId up in the UserModel table (admin check). Identity and
   * the token are checked before this runs. Throws ForbiddenException when the
   * user is not an admin.
   */
  private async checkAdminAccess(nationalId: string): Promise<UserDto> {
    try {
      const dbUser = await this.usersService.getUserByNationalId(
        nationalId,
        true,
      )

      return dbUser
    } catch (error) {
      if (error instanceof NotFoundException) {
        throw new ForbiddenException(ADMIN_ACCESS_REQUIRED)
      }
      logger.error('Admin lookup failed', {
        nationalId,
        error: error instanceof Error ? error.message : 'Unknown error',
      })
      throw new InternalServerErrorException('Admin lookup failed')
    }
  }

  /**
   * Check if user has at least one of the required scopes.
   */
  private hasMatchingScope(
    user: { scope?: unknown } | undefined,
    requiredScopes: string[],
  ): boolean {
    const userScopes = scopeValues(user?.scope)
    return requiredScopes.some((scope) => userScopes.includes(scope))
  }

  /**
   * Get the scopes that match between user and required scopes.
   */
  private getMatchingScopes(
    user: { scope?: unknown } | undefined,
    requiredScopes: string[],
  ): string[] {
    const userScopes = scopeValues(user?.scope)
    return requiredScopes.filter((scope) => userScopes.includes(scope))
  }
}
