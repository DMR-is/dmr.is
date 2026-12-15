/** Where an application to become a partner client stands. */
export enum PartnerClientApplicationStatusEnum {
  /** Waiting for a DoE admin. At most one per kennitala. */
  PENDING = 'PENDING',
  /** An admin approved it and a partner client was created from it. */
  APPROVED = 'APPROVED',
  /** An admin turned it down, optionally with a reason. */
  REJECTED = 'REJECTED',
}
