import {
  ApiDateTime,
  ApiEnum,
  ApiOptionalDateTime,
  ApiOptionalString,
  ApiString,
  ApiUUId,
} from '@dmr.is/decorators'

import { PartnerClientApplicationStatusEnum } from '../models/partner-client-application.enums'

/**
 * An application to become a partner client, with its decision once made:
 * the admin record. My Pages gets `PartnerClientApplicationApplicantDto`
 * (`toApplicantView`) instead, which leaves out the submitter's kennitala and
 * the deciding admin.
 */
export class PartnerClientApplicationDto {
  @ApiUUId()
  id!: string

  @ApiString({ description: 'The applying organisation’s kennitala.' })
  nationalId!: string

  @ApiString({
    description:
      'The applying organisation’s name at submission: from the login token, or from the RSK company registry when the token carried none.',
  })
  name!: string

  @ApiString({ description: 'The payroll system the organisation runs.' })
  payrollSystemName!: string

  @ApiOptionalString({
    nullable: true,
    description:
      'Where the decision is emailed, as the applicant gave it. Null: no email is sent.',
  })
  contactEmail!: string | null

  @ApiString({
    description:
      'Kennitala of the person who submitted: the actor under procuration, else the organisation itself.',
  })
  submittedByNationalId!: string

  @ApiOptionalString({ nullable: true })
  submittedByName!: string | null

  @ApiEnum(PartnerClientApplicationStatusEnum, {
    enumName: 'PartnerClientApplicationStatusEnum',
  })
  status!: PartnerClientApplicationStatusEnum

  @ApiDateTime({ description: 'When the application was submitted.' })
  createdAt!: Date

  @ApiOptionalDateTime({ nullable: true })
  decidedAt!: Date | null

  @ApiOptionalString({
    nullable: true,
    description: 'The DoE admin who approved or rejected it.',
  })
  decidedByUserId!: string | null

  @ApiOptionalString({
    nullable: true,
    description:
      'That admin’s name, resolved for the list. Null on writes and while undecided.',
  })
  decidedByName!: string | null

  @ApiOptionalString({
    nullable: true,
    description: 'Why it was rejected, when the admin gave a reason.',
  })
  rejectionReason!: string | null

  @ApiOptionalString({
    nullable: true,
    description: 'The partner client an approval created.',
  })
  partnerClientId!: string | null
}
