import {
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common'
import { ThrottlerGuard } from '@nestjs/throttler'

import type { DMRUser } from '@dmr.is/island-auth-nest/dmrUser'

/**
 * Limits how often one signed-in applicant can call a route. Staff are not
 * limited.
 *
 * Counts by person, not by IP as `ThrottlerGuard` does: the web servers make
 * the calls, so all applicants would share one count. In a delegated session
 * `nationalId` is the party acted for and `actor` the person signed in, so the
 * count follows the `actor`.
 *
 * Must run after `AuthorizationGuard`, which sets `adminUserId` for staff. Set
 * the limit with `@Throttle({ default: ... })` on the route.
 */
@Injectable()
export class ApplicantThrottlerGuard extends ThrottlerGuard {
  protected async shouldSkip(context: ExecutionContext): Promise<boolean> {
    const user: DMRUser | undefined = context.switchToHttp().getRequest().user

    return !!user?.adminUserId
  }

  protected async getTracker(req: { user?: DMRUser }): Promise<string> {
    const nationalId = req.user?.actor?.nationalId ?? req.user?.nationalId

    // No IP fallback: it would put every such caller in one shared count
    if (!nationalId) {
      throw new ForbiddenException()
    }

    return nationalId
  }
}
