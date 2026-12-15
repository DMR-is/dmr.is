import { ApiOptionalString } from '@dmr.is/decorators'

/** Turning an application down. The reason is optional. */
export class RejectPartnerClientApplicationDto {
  @ApiOptionalString({
    nullable: true,
    maxLength: 2000,
    description: 'Why the application was rejected. Shown to the applicant.',
  })
  reason?: string | null
}
