import {
  createParamDecorator,
  ExecutionContext,
  UnauthorizedException,
} from '@nestjs/common'

import {
  PartnerApplicantContext,
  PartnerApplicantRequest,
} from '../guards/partner-applicant/partner-applicant.guard'

/**
 * The applying organisation, as resolved by `PartnerApplicantGuard`. Throws
 * rather than returning undefined so a handler cannot run without one.
 */
export const CurrentPartnerApplicant = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): PartnerApplicantContext => {
    const applicant = ctx
      .switchToHttp()
      .getRequest<PartnerApplicantRequest>()?.partnerApplicantContext

    if (!applicant) {
      throw new UnauthorizedException()
    }

    return applicant
  },
)
