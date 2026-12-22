import { type DMRUser } from '@dmr.is/island-auth-nest/dmrUser'

import { MutationResponse } from '../shared/dto/mutation.dto'

import { SubscriberDto } from '#lg-api/models/subscriber.model'
export interface ISubscriberService {
  getUserByNationalId(nationalId: DMRUser): Promise<SubscriberDto>
  createSubscriptionForUser(user: DMRUser): Promise<MutationResponse>
}

export const ISubscriberService = Symbol('ISubscriberService')
