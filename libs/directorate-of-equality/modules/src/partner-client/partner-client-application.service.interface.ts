import { PartnerClientApplicationDto } from './dto/partner-client-application.dto'

export type SubmitPartnerClientApplicationInput = {
  /** The applying organisation, from the login token's subject. */
  nationalId: string
  /** Its name, from the same token or else the RSK company registry. */
  name: string
  payrollSystemName: string
  /** The person submitting: the actor under procuration, else the subject. */
  submittedByNationalId: string
  submittedByName?: string | null
  /** Where the decision is emailed. Optional. */
  contactEmail?: string | null
}

export type ApprovePartnerClientApplicationInput = {
  id: string
  actorUserId: string
}

export type RejectPartnerClientApplicationInput = {
  id: string
  actorUserId: string
  reason?: string | null
}

export interface IPartnerClientApplicationService {
  /**
   * Records an application. Refuses a kennitala that is not a company's, an
   * organisation that is already a live partner client, and one that already
   * has an application waiting.
   */
  submit(
    input: SubmitPartnerClientApplicationInput,
  ): Promise<PartnerClientApplicationDto>

  /** One organisation's own applications, newest first. */
  listOwn(nationalId: string): Promise<PartnerClientApplicationDto[]>

  /** Every application, newest first, decided ones included. */
  list(): Promise<PartnerClientApplicationDto[]>

  /**
   * Creates the partner client and stamps the application APPROVED, in one
   * transaction. Refuses an application that is no longer pending.
   */
  approve(
    input: ApprovePartnerClientApplicationInput,
  ): Promise<PartnerClientApplicationDto>

  /** Stamps the application REJECTED. Refuses one no longer pending. */
  reject(
    input: RejectPartnerClientApplicationInput,
  ): Promise<PartnerClientApplicationDto>
}

export const IPartnerClientApplicationService = Symbol(
  'IPartnerClientApplicationService',
)
