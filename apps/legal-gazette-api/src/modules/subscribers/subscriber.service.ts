import { Op } from 'sequelize'

import { Inject, Injectable, NotFoundException } from '@nestjs/common'
import { EventEmitter2 } from '@nestjs/event-emitter'
import { InjectModel } from '@nestjs/sequelize'

import { type DMRUser } from '@dmr.is/island-auth-nest/dmrUser'
import { getSubscriptionEligibility } from '@dmr.is/legal-gazette-schemas'
import { type Logger, LOGGER_PROVIDER } from '@dmr.is/logging'

import { LegalGazetteEvents } from '../../core/constants'
import { SubscriberDto, SubscriberModel } from '../../models/subscriber.model'
import { MutationResponse } from '../../modules/shared/dto/mutation.dto'
import { PgAdvisoryLockService } from '../advert/tasks/lock.service'
import { SubscriberCreatedEvent } from './events/subscriber-created.event'
import { ISubscriberService } from './subscriber.service.interface'

const LOGGING_CONTEXT = 'SubscriberService'
@Injectable()
export class SubscriberService implements ISubscriberService {
  constructor(
    @Inject(LOGGER_PROVIDER) private readonly logger: Logger,

    @InjectModel(SubscriberModel)
    private readonly subscriberModel: typeof SubscriberModel,

    private readonly eventEmitter: EventEmitter2,

    private readonly lock: PgAdvisoryLockService,
  ) {}

  private async handleSubscriptionExpiry(
    subscriber: SubscriberDto,
  ): Promise<SubscriberDto> {
    if (!subscriber.isActive || !subscriber.subscribedTo) {
      return subscriber
    }
    const now = new Date()
    const subscriptionExpiry = new Date(subscriber.subscribedTo)

    if (subscriptionExpiry.valueOf() < now.valueOf()) {
      // Keep subscribedTo: the renewal page shows when the subscription ran
      // out, and an inactive subscriber with a past end date reads as expired.
      // The where clause re-checks the row, so a renewal paid since the read
      // above is not deactivated.
      const [expired] = await this.subscriberModel.update(
        { isActive: false },
        {
          where: {
            id: subscriber.id,
            isActive: true,
            subscribedTo: { [Op.lt]: now },
          },
        },
      )
      if (expired === 0) {
        const current = await this.subscriberModel.findOne({
          where: { id: subscriber.id },
        })
        if (!current) {
          throw new NotFoundException('Subscriber not found')
        }
        return current.fromModel()
      }
      this.logger.info('Subscriber subscription has expired', {
        subscriberId: subscriber.id,
        subscribedTo: subscriber.subscribedTo,
        context: LOGGING_CONTEXT,
      })
      return { ...subscriber, isActive: false }
    }
    return subscriber
  }

  async getUserByNationalId(user: DMRUser): Promise<SubscriberDto> {
    // Check existing subscriber
    const [subscriber] = await this.subscriberModel.findOrCreate({
      where: { nationalId: user.nationalId },
      defaults: {
        nationalId: user.nationalId,
        name: user.name || null,
        isActive: false,
      },
    })

    return this.handleSubscriptionExpiry(subscriber.fromModel())
  }
  async createSubscriptionForUser(user: DMRUser): Promise<MutationResponse> {
    // Use per-user lock to prevent race conditions (double-click, concurrent requests)
    const lockResult = await this.lock.runWithUserLock(
      user.nationalId,
      async (tx) => {
        const subscriber = await this.subscriberModel.findOneOrThrow(
          {
            where: { nationalId: user.nationalId },
            transaction: tx,
          },
          'Subscriber not found when creating subscription',
        )

        const eligibility = getSubscriptionEligibility(subscriber, new Date())
        if (eligibility === 'deactivated') {
          return { success: false }
        }
        if (eligibility === 'active') {
          this.logger.info('Subscription already active, skipping payment', {
            category: 'subscriber-service',
            context: LOGGING_CONTEXT,
            subscriberId: subscriber.id,
            expiresAt: subscriber.subscribedTo,
          })
          return { success: true }
        }

        // Determine the actor nationalId - use actor if exists (delegation), otherwise user
        const actorNationalId = user.actor?.nationalId ?? user.nationalId

        // Emit event for payment processing and WAIT for it to complete
        // emitAsync returns a Promise that resolves when all listeners complete
        // If any listener throws, the error propagates here (requires suppressErrors: false on listener)
        await this.eventEmitter.emitAsync(
          LegalGazetteEvents.SUBSCRIBER_CREATED,
          {
            subscriber: subscriber.fromModel(),
            actorNationalId,
          } as SubscriberCreatedEvent,
        )

        return { success: true }
      },
    )

    // Handle lock acquisition failure (concurrent request for same user)
    if (lockResult.success === false) {
      this.logger.info('Subscription request blocked by concurrent request', {
        category: 'subscriber-service',
        context: LOGGING_CONTEXT,
        nationalId: user.nationalId,
        reason: lockResult.reason,
      })
      // Return success since another request is already processing
      return { success: true }
    }

    return lockResult.result
  }
}
