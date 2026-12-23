import { ApiNationalId, ApiString } from '@dmr.is/decorators'

import { IsKennitala } from '../../report/lib/kennitala-validators'

/**
 * Upper bound on `subsidiaries[]` in a submission. Each entry costs a national
 * registry call, so the list must not be open-ended. Far above any real group.
 */
export const MAX_SUBSIDIARIES = 100

/** Upper bound on each text field of the company snapshot. */
export const MAX_COMPANY_FIELD_LENGTH = 256

/**
 * The reporting company, frozen onto the report as a snapshot rather than
 * looked up at read time — the register is synced from Skatturinn once a year,
 * so a filing is the fresher account of an employer's own details and is meant
 * to keep the figures a report was approved on intact afterwards.
 *
 * **No `nationalId`.** It carried none: the submission rejected any value that
 * was not the authenticated company's, so the only accepted value was the one
 * the server already had, and a caller could do nothing with the field but get
 * it wrong. The snapshot's kennitala now comes from the authenticated company
 * directly, which also makes the two structurally incapable of disagreeing.
 */
export class SubmitReportCompanyDto {
  @ApiString({ maxLength: MAX_COMPANY_FIELD_LENGTH })
  name!: string

  @ApiString({ maxLength: MAX_COMPANY_FIELD_LENGTH })
  address!: string

  @ApiString({ maxLength: MAX_COMPANY_FIELD_LENGTH })
  city!: string

  @ApiString({ maxLength: MAX_COMPANY_FIELD_LENGTH })
  postcode!: string

  @ApiString({ maxLength: MAX_COMPANY_FIELD_LENGTH })
  isatCategory!: string
}

export class SubmitReportSubsidiaryDto {
  @ApiString()
  name!: string

  // `@ApiNationalId()` strips the dash and checks the shape; the checksum keeps
  // a mistyped kennitala from reaching the registry at all.
  @ApiNationalId()
  @IsKennitala()
  nationalId!: string
}
