import { type DMRUser } from '@dmr.is/island-auth-nest/dmrUser'

import { SubscriberDto } from '#lg-api/models/subscriber.model'

import { MutationResponse } from '../shared/dto/mutation.dto'
export interface ISubscriberService {
  getUserByNationalId(nationalId: DMRUser): Promise<SubscriberDto>
  createSubscriptionForUser(user: DMRUser): Promise<MutationResponse>
}

export const ISubscriberService = Symbol('ISubscriberService')
