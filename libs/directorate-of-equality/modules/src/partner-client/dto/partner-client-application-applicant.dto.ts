import {
  ApiDateTime,
  ApiDtoArray,
  ApiEnum,
  ApiOptionalDateTime,
  ApiOptionalString,
  ApiString,
  ApiUUId,
} from '@dmr.is/decorators'

import { PartnerClientApplicationStatusEnum } from '../models/partner-client-application.enums'
import { PartnerClientApplicationDto } from './partner-client-application.dto'

/**
 * An application as the applying organisation sees it on My Pages.
 *
 * Narrower than `PartnerClientApplicationDto` on purpose: any representative of
 * the organisation may read it, so it carries no personal kennitala (the
 * submitter's) and no internal identifiers (the deciding admin, the created
 * firm). The full record stays on the admin side.
 */
export class PartnerClientApplicationApplicantDto {
  @ApiUUId()
  id!: string

  @ApiString({ description: 'The organisation’s name as recorded.' })
  name!: string

  @ApiString({ description: 'The payroll system named in the application.' })
  payrollSystemName!: string

  @ApiOptionalString({
    nullable: true,
    description: 'Where the decision is emailed, as given in the application.',
  })
  contactEmail!: string | null

  @ApiEnum(PartnerClientApplicationStatusEnum, {
    enumName: 'PartnerClientApplicationStatusEnum',
  })
  status!: PartnerClientApplicationStatusEnum

  @ApiDateTime({ description: 'When the application was submitted.' })
  createdAt!: Date

  @ApiOptionalString({
    nullable: true,
    description: 'Who submitted it, by name, when the login carried one.',
  })
  submittedByName!: string | null

  @ApiOptionalDateTime({ nullable: true })
  decidedAt!: Date | null

  @ApiOptionalString({
    nullable: true,
    description: 'Why it was rejected, when a reason was given.',
  })
  rejectionReason!: string | null
}

/** The organisation's own applications, newest first. */
export class GetPartnerClientApplicantApplicationsResponseDto {
  @ApiDtoArray(PartnerClientApplicationApplicantDto)
  applications!: PartnerClientApplicationApplicantDto[]
}

/**
 * Picks the applicant-facing fields by name, so a field added to the internal
 * DTO never reaches My Pages by accident.
 */
export const toApplicantView = (
  application: PartnerClientApplicationDto,
): PartnerClientApplicationApplicantDto => ({
  id: application.id,
  name: application.name,
  payrollSystemName: application.payrollSystemName,
  contactEmail: application.contactEmail,
  status: application.status,
  createdAt: application.createdAt,
  submittedByName: application.submittedByName,
  decidedAt: application.decidedAt,
  rejectionReason: application.rejectionReason,
})
