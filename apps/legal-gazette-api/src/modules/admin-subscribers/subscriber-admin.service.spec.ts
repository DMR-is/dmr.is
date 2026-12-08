import { getModelToken } from '@nestjs/sequelize'
import { Test, TestingModule } from '@nestjs/testing'

import { type DMRUser } from '@dmr.is/island-auth-nest/dmrUser'
import { LOGGER_PROVIDER } from '@dmr.is/logging'

import { SubscriberModel } from '../../models/subscriber.model'
import { ILGNationalRegistryService } from '../national-registry/national-registry.service.interface'
import { SubscriberAdminService } from './subscriber-admin.service'

const adminUser = { adminUserId: 'admin-1' } as unknown as DMRUser

const createSubscriberInstance = (values: {
  isActive: boolean
  subscribedFrom: Date | null
  subscribedTo: Date | null
}) => {
  const instance = {
    id: 'subscriber-123',
    ...values,
    update: jest.fn(),
    fromModel: jest.fn(),
  }
  instance.update.mockImplementation(
    async (changes: Partial<typeof values>) => {
      Object.assign(instance, changes)
      return instance
    },
  )
  instance.fromModel.mockImplementation(() => ({
    id: instance.id,
    isActive: instance.isActive,
    subscribedFrom: instance.subscribedFrom,
    subscribedTo: instance.subscribedTo,
  }))
  return instance
}

describe('SubscriberAdminService', () => {
  let service: SubscriberAdminService
  let subscriberModel: { findByPk: jest.Mock }

  beforeEach(async () => {
    subscriberModel = { findByPk: jest.fn() }
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        SubscriberAdminService,
        { provide: getModelToken(SubscriberModel), useValue: subscriberModel },
        {
          provide: LOGGER_PROVIDER,
          useValue: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
        },
        { provide: ILGNationalRegistryService, useValue: {} },
      ],
    }).compile()
    service = module.get(SubscriberAdminService)
  })

  describe('activateSubscriber', () => {
    const subscribedFrom = new Date('2025-12-06T13:10:19.906Z')

    it('clears an end date that has passed, so the next sign-in does not expire the subscriber again', async () => {
      const instance = createSubscriberInstance({
        isActive: false,
        subscribedFrom,
        subscribedTo: new Date(Date.now() - 24 * 60 * 60 * 1000),
      })
      subscriberModel.findByPk.mockResolvedValue(instance)

      const result = await service.activateSubscriber(instance.id, adminUser)

      expect(instance.update).toHaveBeenCalledWith({
        isActive: true,
        subscribedTo: null,
      })
      expect(result.isActive).toBe(true)
      expect(result.subscribedTo).toBeNull()
    })

    it('keeps an end date that is still ahead', async () => {
      const ahead = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000)
      const instance = createSubscriberInstance({
        isActive: false,
        subscribedFrom,
        subscribedTo: ahead,
      })
      subscriberModel.findByPk.mockResolvedValue(instance)

      const result = await service.activateSubscriber(instance.id, adminUser)

      expect(instance.update).toHaveBeenCalledWith({ isActive: true })
      expect(result.subscribedTo).toEqual(ahead)
    })

    it('activates a subscriber with no end date as before', async () => {
      const instance = createSubscriberInstance({
        isActive: false,
        subscribedFrom: null,
        subscribedTo: null,
      })
      subscriberModel.findByPk.mockResolvedValue(instance)

      await service.activateSubscriber(instance.id, adminUser)

      expect(instance.update).toHaveBeenCalledWith({ isActive: true })
    })
  })
})
