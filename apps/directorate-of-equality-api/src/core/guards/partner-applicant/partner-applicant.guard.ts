import {
  CanActivate,
  ExecutionContext,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common'

import {
  resolveActorName,
  resolveActorNationalId,
} from '@dmr.is/doe-modules/api-key'
import { type DMRUser } from '@dmr.is/island-auth-nest/dmrUser'
import { type Logger, LOGGER_PROVIDER } from '@dmr.is/logging'

import {
  assertCompanyToken,
  SELF_SERVICE_TOKEN_SCOPES,
} from '../token-surface/token-surface'

/** Who is applying, read from the token and nowhere else. */
export type PartnerApplicantContext = {
  /** The organisation: the token's subject. */
  nationalId: string
  /** The organisation's name as island.is gives it. May be blank. */
  name: string
  /** The person submitting: the actor under procuration, else the subject. */
  submittedByNationalId: string
  submittedByName: string | null
}

export type PartnerApplicantRequest = {
  user?: DMRUser
  partnerApplicantContext?: PartnerApplicantContext
}

const LOGGING_CONTEXT = 'PartnerApplicantGuard'

/**
 * Identifies an organisation applying to become a partner client, from island.is
 * My Pages.
 *
 * Neither existing identity guard fits an applicant. `CompanyResourceGuard`
 * would put the firm in the employer register, which makes it the subject of
 * reminders and fines. `PartnerClientResourceGuard` 404s anyone not yet
 * approved, which is everyone who would apply.
 *
 * So this binds the request to the caller's own kennitala and nothing more. It
 * reads no row and provisions none. That is enough only because every route
 * behind it writes nothing but application rows keyed to that kennitala, reads
 * only rows keyed to it (its applications and, on submit, whether it is
 * already a provider), and takes no kennitala or name from the request. A
 * route that needs anything wider belongs behind a different guard.
 *
 * Self-service token only: applying is a My Pages action, never the island.is
 * application system's.
 */
@Injectable()
export class PartnerApplicantGuard implements CanActivate {
  constructor(@Inject(LOGGER_PROVIDER) private readonly logger: Logger) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<PartnerApplicantRequest>()
    const user = request.user

    if (!user || !user.nationalId) {
      this.logger.error('Current user does not have a national ID', {
        context: LOGGING_CONTEXT,
      })
      throw new UnauthorizedException()
    }

    assertCompanyToken(
      user,
      this.logger,
      LOGGING_CONTEXT,
      SELF_SERVICE_TOKEN_SCOPES,
    )

    request.partnerApplicantContext = {
      nationalId: user.nationalId,
      name: user.name ?? '',
      submittedByNationalId: resolveActorNationalId(user),
      submittedByName: resolveActorName(user),
    }

    return true
  }
}
