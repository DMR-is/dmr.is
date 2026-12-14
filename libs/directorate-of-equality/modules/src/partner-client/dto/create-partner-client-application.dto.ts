import { ApiString } from '@dmr.is/decorators'

/**
 * Applying to become a partner client. Only the payroll system is asked for:
 * the organisation and the person submitting come from the login token, never
 * from the body.
 */
export class CreatePartnerClientApplicationDto {
  @ApiString({
    minLength: 1,
    maxLength: 256,
    description: 'The payroll system the organisation runs (nafn launakerfis).',
  })
  payrollSystemName!: string
}
