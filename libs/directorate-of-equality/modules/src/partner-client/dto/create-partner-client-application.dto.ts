import { Transform } from 'class-transformer'
import { IsEmail } from 'class-validator'

import { ApiOptionalString, ApiString } from '@dmr.is/decorators'

/**
 * Applying to become a partner client. Only the payroll system and an optional
 * contact email are asked for: the organisation and the person submitting come
 * from the login token, never from the body.
 */
export class CreatePartnerClientApplicationDto {
  @ApiString({
    minLength: 1,
    maxLength: 256,
    description: 'The payroll system the organisation runs (nafn launakerfis).',
  })
  payrollSystemName!: string

  // Trimmed, and a blank field read as not given, so a form that sends ''
  // for an empty input is not refused by @IsEmail.
  @Transform(({ value }) =>
    typeof value === 'string' ? value.trim() || undefined : value,
  )
  @ApiOptionalString({
    maxLength: 320,
    nullable: true,
    description:
      'Where the decision is emailed. Optional: without it no email is sent.',
  })
  // SES takes only ASCII before the @, so refuse what it could not deliver
  // rather than tell the admin an email will go out.
  @IsEmail({ allow_utf8_local_part: false })
  contactEmail?: string | null
}
