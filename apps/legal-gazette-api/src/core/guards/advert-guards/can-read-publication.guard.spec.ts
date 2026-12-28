import {
  BadRequestException,
  ExecutionContext,
  NotFoundException,
} from '@nestjs/common'
import { getModelToken } from '@nestjs/sequelize'
import { Test, TestingModule } from '@nestjs/testing'

import { type DMRUser } from '@dmr.is/island-auth-nest/dmrUser'

import { AdvertPublicationModel } from '#src/models/advert-publication.model'

import { CanReadPublicationGuard } from './can-read-publication.guard'

const PUBLICATION_ID = '7f1c2a9e-3b4d-4c5e-8f60-123456789abc'
const OWNER_NATIONAL_ID = '1122334455'

const staff = { nationalId: '1234567890', adminUserId: 'admin-1' } as DMRUser
const owner = { nationalId: OWNER_NATIONAL_ID } as DMRUser
const reader = { nationalId: '0987654321' } as DMRUser

describe('CanReadPublicationGuard', () => {
  let guard: CanReadPublicationGuard
  const publicationModel = { findOne: jest.fn() }

  const buildPublication = (publishedAt: Date | null) => ({
    id: PUBLICATION_ID,
    publishedAt,
    advert: { id: 'advert-1', createdByNationalId: OWNER_NATIONAL_ID },
  })

  const contextFor = (
    user: DMRUser | undefined,
    publicationId = PUBLICATION_ID,
  ): ExecutionContext =>
    ({
      switchToHttp: () => ({
        getRequest: () => ({ user, params: { publicationId } }),
      }),
    }) as unknown as ExecutionContext

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        CanReadPublicationGuard,
        {
          provide: getModelToken(AdvertPublicationModel),
          useValue: publicationModel,
        },
      ],
    }).compile()

    guard = module.get(CanReadPublicationGuard)
  })

  afterEach(() => {
    jest.clearAllMocks()
  })

  it('loads only the publication date and the advert owner', async () => {
    publicationModel.findOne.mockResolvedValue(
      buildPublication(new Date('2030-01-10T09:00:00.000Z')),
    )

    await guard.canActivate(contextFor(reader))

    expect(publicationModel.findOne).toHaveBeenCalledWith(
      expect.objectContaining({
        attributes: ['id', 'publishedAt'],
        where: { id: PUBLICATION_ID },
        include: [
          expect.objectContaining({
            as: 'advert',
            attributes: ['id', 'createdByNationalId'],
            required: true,
          }),
        ],
      }),
    )
  })

  it.each([
    ['staff', staff],
    ['the owner', owner],
    ['another reader', reader],
    ['a request with no user', undefined],
  ])('lets %s read a published version', async (_, user) => {
    publicationModel.findOne.mockResolvedValue(
      buildPublication(new Date('2030-01-10T09:00:00.000Z')),
    )

    await expect(guard.canActivate(contextFor(user))).resolves.toBe(true)
  })

  it.each([
    ['staff', staff],
    ['the owner', owner],
  ])('lets %s read a scheduled version', async (_, user) => {
    publicationModel.findOne.mockResolvedValue(buildPublication(null))

    await expect(guard.canActivate(contextFor(user))).resolves.toBe(true)
  })

  it('answers an unknown id with 404', async () => {
    publicationModel.findOne.mockResolvedValue(null)

    await expect(guard.canActivate(contextFor(staff))).rejects.toThrow(
      new NotFoundException('Entity not found'),
    )
  })

  it('answers an id that is not a UUID with 400 and no lookup', async () => {
    await expect(
      guard.canActivate(contextFor(staff, 'not-a-uuid')),
    ).rejects.toBeInstanceOf(BadRequestException)

    expect(publicationModel.findOne).not.toHaveBeenCalled()
  })
})
