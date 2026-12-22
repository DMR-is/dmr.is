import { Utils } from 'sequelize'

import { getModelToken } from '@nestjs/sequelize'
import { Test, TestingModule } from '@nestjs/testing'

import { type DMRUser } from '@dmr.is/island-auth-nest/dmrUser'
import { LOGGER_PROVIDER } from '@dmr.is/logging'

import { SubscriberModel } from '#lg-api/models/subscriber.model'

import { ILGNationalRegistryService } from '../national-registry/national-registry.service.interface'
import { SubscriberAdminService } from './subscriber-admin.service'

const adminUser = { adminUserId: 'admin-1' } as unknown as DMRUser

type SubscriberRow = {
  id: string
  isActive: boolean
  subscribedFrom: Date | null
  subscribedTo: Date | null
}

// The only SQL the fake table evaluates. Its semantics are checked against
// Postgres separately; any other literal fails the test.
const CLEAR_PAST_END_DATE =
  'CASE WHEN subscribed_to < NOW() THEN NULL ELSE subscribed_to END'

const createSubscriberTable = (initial: Omit<SubscriberRow, 'id'>) => {
  const row: SubscriberRow = { id: 'subscriber-123', ...initial }
  const instance: SubscriberRow & {
    reload: jest.Mock
    fromModel: jest.Mock
  } = {
    ...row,
    reload: jest.fn(async () => {
      Object.assign(instance, row)
    }),
    fromModel: jest.fn(
      (): SubscriberRow => ({
        id: instance.id,
        isActive: instance.isActive,
        subscribedFrom: instance.subscribedFrom,
        subscribedTo: instance.subscribedTo,
      }),
    ),
  }
  const update = jest.fn(
    async (
      values: Record<string, unknown>,
      { where }: { where: { id: string } },
    ) => {
      if (where.id !== row.id) return [0]
      const next = { ...values }
      if (next.subscribedTo instanceof Utils.Literal) {
        if (next.subscribedTo.val !== CLEAR_PAST_END_DATE) {
          throw new Error(`fake table cannot evaluate ${next.subscribedTo.val}`)
        }
        next.subscribedTo =
          row.subscribedTo !== null && row.subscribedTo < new Date()
            ? null
            : row.subscribedTo
      }
      Object.assign(row, next)
      return [1]
    },
  )
  return { row, instance, update }
}

describe('SubscriberAdminService', () => {
  let service: SubscriberAdminService
  let subscriberModel: { findByPk: jest.Mock; update: jest.Mock }

  beforeEach(async () => {
    subscriberModel = { findByPk: jest.fn(), update: jest.fn() }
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
    const DAY = 24 * 60 * 60 * 1000

    const useTable = (table: ReturnType<typeof createSubscriberTable>) => {
      subscriberModel.findByPk.mockResolvedValue(table.instance)
      subscriberModel.update.mockImplementation(table.update)
    }

    it('clears an end date that has passed, so the next sign-in does not expire the subscriber again', async () => {
      const table = createSubscriberTable({
        isActive: false,
        subscribedFrom,
        subscribedTo: new Date(Date.now() - DAY),
      })
      useTable(table)

      const result = await service.activateSubscriber(table.row.id, adminUser)

      expect(subscriberModel.update).toHaveBeenCalledTimes(1)
      expect(table.row).toMatchObject({ isActive: true, subscribedTo: null })
      expect(result.isActive).toBe(true)
      expect(result.subscribedTo).toBeNull()
    })

    it('keeps the end date of a renewal paid after the subscriber was read', async () => {
      const table = createSubscriberTable({
        isActive: false,
        subscribedFrom,
        subscribedTo: new Date(Date.now() - DAY),
      })
      const renewedTo = new Date(Date.now() + 365 * DAY)
      subscriberModel.findByPk.mockImplementation(async () => {
        // The admin's read returns the expired row, then the payment commits
        Object.assign(table.row, { isActive: true, subscribedTo: renewedTo })
        return table.instance
      })
      subscriberModel.update.mockImplementation(table.update)

      const result = await service.activateSubscriber(table.row.id, adminUser)

      expect(table.row).toMatchObject({
        isActive: true,
        subscribedTo: renewedTo,
      })
      expect(result.subscribedTo).toEqual(renewedTo)
    })

    it('keeps an end date that is still ahead', async () => {
      const ahead = new Date(Date.now() + 30 * DAY)
      const table = createSubscriberTable({
        isActive: false,
        subscribedFrom,
        subscribedTo: ahead,
      })
      useTable(table)

      const result = await service.activateSubscriber(table.row.id, adminUser)

      expect(table.row).toMatchObject({ isActive: true, subscribedTo: ahead })
      expect(result.subscribedTo).toEqual(ahead)
    })

    it('activates a subscriber with no end date as before', async () => {
      const table = createSubscriberTable({
        isActive: false,
        subscribedFrom: null,
        subscribedTo: null,
      })
      useTable(table)

      const result = await service.activateSubscriber(table.row.id, adminUser)

      expect(table.row).toMatchObject({ isActive: true, subscribedTo: null })
      expect(result.isActive).toBe(true)
    })
  })
})
