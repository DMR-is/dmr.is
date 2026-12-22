/* eslint-disable @typescript-eslint/no-explicit-any */
import { Op } from 'sequelize'

import { BadRequestException } from '@nestjs/common'
import { getModelToken } from '@nestjs/sequelize'
import { Test, TestingModule } from '@nestjs/testing'

import {
  ApplicationTypeEnum,
  DIVISION_MEETING_MIN_DATE_MESSAGE,
  DIVISION_MEETING_NOTICE_MESSAGE,
  PUBLISHING_DATE_CUTOFF_MESSAGE,
  SettlementType,
} from '@dmr.is/legal-gazette-schemas'
import { LOGGER_PROVIDER } from '@dmr.is/logging'

import { RecallApplicationService } from './recall-application.service'

import {
  RECALL_BANKRUPTCY_ADVERT_TYPE_ID,
  RECALL_DECEASED_ADVERT_TYPE_ID,
} from '#lg-api/core/constants'
import { AdvertModel, AdvertTemplateType } from '#lg-api/models/advert.model'
import {
  ApplicationModel,
  ApplicationStatusEnum,
} from '#lg-api/models/application.model'
import { CategoryDefaultIdEnum } from '#lg-api/models/category.model'
import { StatusIdEnum } from '#lg-api/models/status.model'
import { TypeIdEnum } from '#lg-api/models/type.model'
import { IAdvertService } from '#lg-api/modules/advert/advert.service.interface'

describe('RecallApplicationService', () => {
  let service: RecallApplicationService
  let advertModel: {
    findOne: jest.Mock
    findOneOrThrow: jest.Mock
  }
  let applicationModel: {
    findByPk: jest.Mock
    findOne: jest.Mock
    findOneOrThrow: jest.Mock
  }
  let advertService: {
    createAdvert: jest.Mock
  }
  let logger: { error: jest.Mock }
  const APPLICATION_ID = 'test-app-id-123'
  const mockUser = {
    name: 'Test User',
    nationalId: '0101302399',
  } as any

  const createMockSettlement = (overrides: Record<string, unknown> = {}) => ({
    id: 'settlement-123',
    type: SettlementType.DEFAULT,
    liquidatorName: 'Jane Liquidator',
    liquidatorLocation: 'Reykjavik',
    liquidatorRecallStatementLocation: 'Harbor 1',
    liquidatorRecallStatementType: 'LIQUIDATOR_LOCATION',
    name: 'Original Settlement',
    nationalId: '1111111111',
    address: 'Settlement Street 1',
    deadline: new Date('2026-03-01'),
    dateOfDeath: null,
    endingDate: null,
    declaredClaims: null,
    companies: undefined,
    update: jest.fn(),
    ...overrides,
  })

  const createDivisionEndingBody = () =>
    ({
      additionalText: 'Wrap up',
      content: '<p>Division ending content</p>',
      declaredClaims: 345,
      endingDate: new Date('2026-05-01T00:00:00.000Z'),
      scheduledAt: new Date('2026-05-05T00:00:00.000Z'),
      signature: {
        date: new Date('2026-05-01T00:00:00.000Z'),
        name: 'Lawyer',
        location: 'Akureyri',
        onBehalfOf: null,
      },
    }) as any

  const createMockApplication = (overrides: Record<string, unknown> = {}) => ({
    id: APPLICATION_ID,
    caseId: 'case-123',
    settlementId: 'settlement-123',
    settlement: createMockSettlement(),
    applicationType: ApplicationTypeEnum.RECALL_BANKRUPTCY,
    status: ApplicationStatusEnum.SUBMITTED,
    answers: {
      communicationChannels: [{ email: 'test@example.com' }],
    },
    update: jest.fn().mockResolvedValue(undefined),
    ...overrides,
  })

  // The publishing-date checks read the clock. Only Date is faked, so the
  // Nest/Sequelize promise plumbing keeps its real timers.
  const pinClock = (iso: string) =>
    jest.useFakeTimers({
      now: new Date(iso),
      doNotFake: [
        'nextTick',
        'setImmediate',
        'setTimeout',
        'setInterval',
        'queueMicrotask',
      ],
    })

  beforeEach(async () => {
    const mockLogger = {
      debug: jest.fn(),
      info: jest.fn(),
      warn: jest.fn(),
      error: jest.fn(),
    }
    const mockAdvertService = {
      createAdvert: jest.fn(),
    }
    const mockApplicationModel = {
      findByPk: jest.fn(),
      findOne: jest.fn(),
      findOneOrThrow: jest.fn(),
    }
    const mockAdvertModel = {
      findOne: jest.fn(),
      findOneOrThrow: jest.fn(),
    }
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        RecallApplicationService,
        {
          provide: LOGGER_PROVIDER,
          useValue: mockLogger,
        },
        {
          provide: IAdvertService,
          useValue: mockAdvertService,
        },
        {
          provide: getModelToken(ApplicationModel),
          useValue: mockApplicationModel,
        },
        {
          provide: getModelToken(AdvertModel),
          useValue: mockAdvertModel,
        },
      ],
    }).compile()
    service = module.get<RecallApplicationService>(RecallApplicationService)
    advertModel = module.get(getModelToken(AdvertModel))
    applicationModel = module.get(getModelToken(ApplicationModel))
    advertService = module.get(IAdvertService)
    logger = module.get(LOGGER_PROVIDER)
  })

  afterEach(() => {
    jest.clearAllMocks()
  })

  describe('min date queries', () => {
    // A rejected advert never reached the public, so it must not push the
    // deadlines for later adverts around.
    const excludesTerminatedAdverts = (call: any) =>
      expect(call[0].where.statusId).toEqual({
        [Op.notIn]: [StatusIdEnum.REJECTED, StatusIdEnum.WITHDRAWN],
      })

    it('should exclude rejected adverts when finding the division meeting date', async () => {
      advertModel.findOne.mockResolvedValue(null)

      await service.getMinDateForDivisionMeeting(APPLICATION_ID)

      expect(advertModel.findOne.mock.calls.length).toBeGreaterThan(0)
      advertModel.findOne.mock.calls.forEach(excludesTerminatedAdverts)
    })

    // Every meeting counts from the recall's first publication, so that is
    // the only advert looked up.
    it('should look up only the recall adverts', async () => {
      advertModel.findOne.mockResolvedValue(null)

      await service.getMinDateForDivisionMeeting(APPLICATION_ID)

      expect(advertModel.findOne).toHaveBeenCalledTimes(1)
      expect(advertModel.findOne.mock.calls[0][0].where.typeId).toEqual({
        [Op.in]: [
          RECALL_BANKRUPTCY_ADVERT_TYPE_ID,
          RECALL_DECEASED_ADVERT_TYPE_ID,
        ],
      })
    })
  })

  // The recall types are queried with Op.in, a skiptafundur or a skiptalok by
  // its own type id.
  const mockAdvertLookups = ({
    divisionMeeting = null,
    recall = null,
  }: {
    divisionMeeting?: Record<string, unknown> | null
    recall?: Record<string, unknown> | null
  }) =>
    advertModel.findOne.mockImplementation(async (options: any) => {
      const typeId = options.where.typeId

      if (typeId === TypeIdEnum.DIVISION_MEETING) {
        return divisionMeeting
      }

      if (typeId === TypeIdEnum.DIVISION_ENDING) {
        return null
      }

      return recall
    })

  const recallAdvert = ({
    firstPublication,
    divisionMeetingDate = null,
  }: {
    firstPublication: string
    divisionMeetingDate?: string | null
  }) => ({
    id: 'recall-advert-123',
    createdAt: new Date('2026-11-25'),
    divisionMeetingDate: divisionMeetingDate
      ? new Date(divisionMeetingDate)
      : null,
    publications: [
      {
        id: 'pub-123',
        scheduledAt: new Date(firstPublication),
        publishedAt: new Date(firstPublication),
      },
    ],
  })

  const divisionMeetingAdvert = ({
    meetingDate,
    publishedAt,
  }: {
    meetingDate: string
    publishedAt: string
  }) => ({
    id: 'division-meeting-123',
    createdAt: new Date(publishedAt),
    divisionMeetingDate: new Date(meetingDate),
    publications: [
      {
        id: 'pub-456',
        scheduledAt: new Date(publishedAt),
        publishedAt: new Date(publishedAt),
      },
    ],
  })

  describe('getMinDateForDivisionMeeting', () => {
    afterEach(() => {
      jest.useRealTimers()
    })

    it('should return the next valid publishing date when no adverts exist', async () => {
      pinClock('2026-12-02T10:00:00.000Z')
      mockAdvertLookups({})

      const result = await service.getMinDateForDivisionMeeting(APPLICATION_ID)

      expect(result.minDate).toEqual(new Date('2026-12-02T10:00:00.000Z'))
    })

    it('should give two months and a week after the first publication', async () => {
      // 1 Dec + 2 months + 7 days = Monday 8 Feb, not 63 days on (2 Feb).
      pinClock('2026-12-02T10:00:00.000Z')
      mockAdvertLookups({
        recall: recallAdvert({ firstPublication: '2026-12-01T00:00:00.000Z' }),
      })

      const result = await service.getMinDateForDivisionMeeting(APPLICATION_ID)

      expect(result.minDate).toEqual(new Date('2027-02-08T00:00:00.000Z'))
    })

    it('should move a minimum on a weekend to the next weekday', async () => {
      // 31 Dec + 2 months = 28 Feb, + 7 days = Sunday 7 March.
      pinClock('2027-01-04T10:00:00.000Z')
      mockAdvertLookups({
        recall: recallAdvert({ firstPublication: '2026-12-31T00:00:00.000Z' }),
      })

      const result = await service.getMinDateForDivisionMeeting(APPLICATION_ID)

      expect(result.minDate).toEqual(new Date('2027-03-08T00:00:00.000Z'))
    })

    it('should keep the minimum when a meeting is already set', async () => {
      pinClock('2026-12-02T10:00:00.000Z')
      mockAdvertLookups({
        divisionMeeting: divisionMeetingAdvert({
          meetingDate: '2027-02-22T14:00:00.000Z',
          publishedAt: '2026-12-02T00:00:00.000Z',
        }),
        recall: recallAdvert({
          firstPublication: '2026-12-01T00:00:00.000Z',
          divisionMeetingDate: '2027-02-15T13:00:00.000Z',
        }),
      })

      const result = await service.getMinDateForDivisionMeeting(APPLICATION_ID)

      expect(result.minDate).toEqual(new Date('2027-02-08T00:00:00.000Z'))
    })

    // A meeting advertised on its own needs only a week from its own
    // publication, which the publishing date picker enforces; the previous
    // meeting sets no floor.
    it('should give the next publishing day once the minimum has passed', async () => {
      pinClock('2026-04-14T09:00:00.000Z')
      mockAdvertLookups({
        divisionMeeting: divisionMeetingAdvert({
          meetingDate: '2026-04-13T14:00:00.000Z',
          publishedAt: '2026-04-03T00:00:00.000Z',
        }),
        recall: recallAdvert({ firstPublication: '2026-01-05T00:00:00.000Z' }),
      })

      const result = await service.getMinDateForDivisionMeeting(APPLICATION_ID)

      expect(result.minDate).toEqual(new Date('2026-04-14T09:00:00.000Z'))
    })
  })

  describe('addDivisionMeeting', () => {
    // The fixtures publish on 2026-04-07 for a meeting on 2026-04-15, so the
    // clock is pinned to the morning of the publication day.
    beforeEach(() => {
      pinClock('2026-04-07T10:00:00.000Z')
    })

    afterEach(() => {
      jest.useRealTimers()
    })

    const createDivisionMeetingBody = ({
      meetingDate = '2026-04-15T14:00:00.000Z',
      scheduledAt = '2026-04-07T00:00:00.000Z',
    } = {}) =>
      ({
        meetingDate: new Date(meetingDate),
        scheduledAt: new Date(scheduledAt),
        meetingLocation: 'Court House',
        signature: { name: 'Lawyer', location: 'Reykjavik', onBehalfOf: null },
      }) as any

    const allowCreate = () => {
      applicationModel.findOneOrThrow.mockResolvedValue(
        createMockApplication() as any,
      )
      advertModel.findOne.mockResolvedValue(null)
      advertService.createAdvert.mockResolvedValue({
        id: 'advert-456',
        settlement: { id: 'settlement-456' },
      })
    }

    it('should reject a publication today when submitted after noon', async () => {
      pinClock('2026-04-07T12:30:00.000Z')
      allowCreate()

      await expect(
        service.addDivisionMeeting(
          APPLICATION_ID,
          createDivisionMeetingBody(),
          mockUser,
        ),
      ).rejects.toThrow(PUBLISHING_DATE_CUTOFF_MESSAGE)

      expect(advertService.createAdvert).not.toHaveBeenCalled()
    })

    it('should accept a publication today when submitted before noon', async () => {
      pinClock('2026-04-07T09:00:00.000Z')
      allowCreate()

      await service.addDivisionMeeting(
        APPLICATION_ID,
        createDivisionMeetingBody(),
        mockUser,
      )

      expect(advertService.createAdvert).toHaveBeenCalled()
    })

    it('should reject a publication less than a week before the meeting', async () => {
      allowCreate()

      await expect(
        service.addDivisionMeeting(
          APPLICATION_ID,
          createDivisionMeetingBody({
            meetingDate: '2026-04-13T14:00:00.000Z',
          }),
          mockUser,
        ),
      ).rejects.toThrow(DIVISION_MEETING_NOTICE_MESSAGE)

      expect(advertService.createAdvert).not.toHaveBeenCalled()
    })

    it('should accept a publication exactly a week before the meeting', async () => {
      allowCreate()

      await service.addDivisionMeeting(
        APPLICATION_ID,
        createDivisionMeetingBody({ meetingDate: '2026-04-14T09:00:00.000Z' }),
        mockUser,
      )

      expect(advertService.createAdvert).toHaveBeenCalled()
    })

    it('should publish on the chosen day, not on the meeting date', async () => {
      allowCreate()

      await service.addDivisionMeeting(
        APPLICATION_ID,
        createDivisionMeetingBody({
          meetingDate: '2026-04-20T13:00:00.000Z',
          scheduledAt: '2026-04-09T00:00:00.000Z',
        }),
        mockUser,
      )

      expect(advertService.createAdvert).toHaveBeenCalledWith(
        expect.objectContaining({
          scheduledAt: [new Date('2026-04-09T00:00:00.000Z')],
          divisionMeetingDate: new Date('2026-04-20T13:00:00.000Z'),
        }),
      )
    })

    describe('minimum after the recall', () => {
      const allowCreateWith = (
        lookups: Parameters<typeof mockAdvertLookups>[0],
      ) => {
        applicationModel.findOneOrThrow.mockResolvedValue(
          createMockApplication() as any,
        )
        mockAdvertLookups(lookups)
        advertService.createAdvert.mockResolvedValue({
          id: 'advert-456',
          settlement: { id: 'settlement-456' },
        })
      }

      // First published 1 December 2026, so no meeting may be held before
      // Monday 8 February 2027.
      const recall = recallAdvert({
        firstPublication: '2026-12-01T00:00:00.000Z',
      })

      const meetingOn = (meetingDate: string) =>
        service.addDivisionMeeting(
          APPLICATION_ID,
          createDivisionMeetingBody({
            meetingDate,
            scheduledAt: '2027-01-26T00:00:00.000Z',
          }),
          mockUser,
        )

      beforeEach(() => {
        pinClock('2027-01-25T10:00:00.000Z')
      })

      it('should reject a meeting before two months and a week from the first publication', async () => {
        allowCreateWith({ recall })

        const attempt = meetingOn('2027-02-07T14:00:00.000Z')

        await expect(attempt).rejects.toBeInstanceOf(BadRequestException)
        await expect(attempt).rejects.toThrow(DIVISION_MEETING_MIN_DATE_MESSAGE)
        expect(advertService.createAdvert).not.toHaveBeenCalled()
      })

      it('should accept a meeting on that day', async () => {
        allowCreateWith({ recall })

        await meetingOn('2027-02-08T09:00:00.000Z')

        expect(advertService.createAdvert).toHaveBeenCalled()
      })

      // An extra meeting dated before the one already set would be held
      // first, so it is held to the same minimum.
      it('should reject an extra meeting before the minimum when one is set in the recall', async () => {
        allowCreateWith({
          recall: recallAdvert({
            firstPublication: '2026-12-01T00:00:00.000Z',
            divisionMeetingDate: '2027-02-15T13:00:00.000Z',
          }),
        })

        await expect(meetingOn('2027-02-07T14:00:00.000Z')).rejects.toThrow(
          DIVISION_MEETING_MIN_DATE_MESSAGE,
        )
        expect(advertService.createAdvert).not.toHaveBeenCalled()
      })

      it('should reject an extra meeting before the minimum when one is already advertised', async () => {
        allowCreateWith({
          divisionMeeting: divisionMeetingAdvert({
            meetingDate: '2027-02-22T14:00:00.000Z',
            publishedAt: '2027-01-20T00:00:00.000Z',
          }),
          recall,
        })

        await expect(meetingOn('2027-02-07T14:00:00.000Z')).rejects.toThrow(
          DIVISION_MEETING_MIN_DATE_MESSAGE,
        )
        expect(advertService.createAdvert).not.toHaveBeenCalled()
      })

      it('should skip the check when no recall has been published', async () => {
        allowCreateWith({})

        await meetingOn('2027-02-02T14:00:00.000Z')

        expect(advertService.createAdvert).toHaveBeenCalled()
      })
    })

    describe('later meetings', () => {
      const allowCreateAfter = (previousMeetingDate: string) => {
        applicationModel.findOneOrThrow.mockResolvedValue(
          createMockApplication() as any,
        )
        mockAdvertLookups({
          divisionMeeting: divisionMeetingAdvert({
            meetingDate: previousMeetingDate,
            publishedAt: '2026-04-01T00:00:00.000Z',
          }),
          recall: recallAdvert({
            firstPublication: '2026-01-05T00:00:00.000Z',
          }),
        })
        advertService.createAdvert.mockResolvedValue({
          id: 'advert-456',
          settlement: { id: 'settlement-456' },
        })
      }

      beforeEach(() => {
        pinClock('2026-04-20T09:00:00.000Z')
      })

      // The client's example: last meeting 13 April, advert published 20
      // April, next meeting 27 April.
      it('should accept a meeting a week after its own publication', async () => {
        allowCreateAfter('2026-04-13T14:00:00.000Z')

        await service.addDivisionMeeting(
          APPLICATION_ID,
          createDivisionMeetingBody({
            meetingDate: '2026-04-27T14:00:00.000Z',
            scheduledAt: '2026-04-20T00:00:00.000Z',
          }),
          mockUser,
        )

        expect(advertService.createAdvert).toHaveBeenCalled()
      })

      it('should accept a meeting less than a week after the previous one', async () => {
        allowCreateAfter('2026-04-24T14:00:00.000Z')

        await service.addDivisionMeeting(
          APPLICATION_ID,
          createDivisionMeetingBody({
            meetingDate: '2026-04-27T14:00:00.000Z',
            scheduledAt: '2026-04-20T00:00:00.000Z',
          }),
          mockUser,
        )

        expect(advertService.createAdvert).toHaveBeenCalled()
      })
    })

    it('should clone the current settlement into a new advert settlement', async () => {
      const application = createMockApplication()

      applicationModel.findOneOrThrow.mockResolvedValue(application as any)
      advertService.createAdvert.mockResolvedValue({
        id: 'advert-456',
        settlement: { id: 'settlement-456' },
      })

      const body = {
        additionalText: 'Additional note',
        content: '<p>Division meeting content</p>',
        meetingDate: new Date('2026-04-15T10:00:00.000Z'),
        scheduledAt: new Date('2026-04-08T00:00:00.000Z'),
        meetingLocation: 'Court House',
        signature: {
          date: new Date('2026-04-01T10:00:00.000Z'),
          name: 'Lawyer',
          location: 'Reykjavik',
          onBehalfOf: null,
        },
      }

      await service.addDivisionMeeting(APPLICATION_ID, body, mockUser)

      const createAdvertCall = advertService.createAdvert.mock.calls[0][0]

      expect(createAdvertCall).toEqual(
        expect.objectContaining({
          applicationId: APPLICATION_ID,
          typeId: TypeIdEnum.DIVISION_MEETING,
          categoryId: CategoryDefaultIdEnum.DIVISION_MEETINGS,
          templateType: AdvertTemplateType.DIVISION_MEETING_BANKRUPTCY,
          title: 'Skiptafundur - Original Settlement',
          additionalText: 'Additional note',
          content: '<p>Division meeting content</p>',
          settlement: {
            settlementType: SettlementType.DEFAULT,
            liquidatorName: 'Jane Liquidator',
            liquidatorLocation: 'Reykjavik',
            recallRequirementStatementLocation: 'Harbor 1',
            recallRequirementStatementType: 'LIQUIDATOR_LOCATION',
            name: 'Original Settlement',
            nationalId: '1111111111',
            address: 'Settlement Street 1',
            deadline: new Date('2026-03-01'),
            dateOfDeath: undefined,
            endingDate: undefined,
            declaredClaims: undefined,
            companies: undefined,
          },
        }),
      )
      expect(createAdvertCall.settlementId).toBeUndefined()
      expect(application.update).toHaveBeenCalledWith({
        settlementId: 'settlement-456',
      })
    })
  })

  describe('submitRecallApplication', () => {
    // First published 1 December 2026, so a meeting set in the recall may be
    // held from Monday 8 February 2027.
    beforeEach(() => {
      pinClock('2026-12-01T08:00:00.000Z')
    })

    afterEach(() => {
      jest.useRealTimers()
    })

    const bankruptcyAnswers = (meetingDate: string) => ({
      prequisitesAccepted: true,
      publishingDates: ['2026-12-01T00:00:00.000Z', '2026-12-08T00:00:00.000Z'],
      signature: { name: 'Skiptastjóri' },
      communicationChannels: [{ email: 'skiptastjori@example.com' }],
      fields: {
        courtAndJudgmentFields: {
          courtDistrict: {
            id: '00000000-0000-4000-8000-000000000000',
            title: 'Héraðsdómur Reykjavíkur',
            slug: 'heradsdomur-reykjavikur',
          },
          judgmentDate: '2026-11-20T00:00:00.000Z',
        },
        divisionMeetingFields: {
          meetingDate,
          meetingLocation: 'Skrifstofa skiptastjóra',
        },
        settlementFields: {
          name: 'Jón Jónsson',
          nationalId: '0101302399',
          address: 'Gata 1',
          liquidatorName: 'Skiptastjóri',
          liquidatorLocation: 'Reykjavík',
          recallRequirementStatementType: 'LIQUIDATOR_LOCATION',
          recallRequirementStatementLocation: 'Reykjavík',
          deadlineDate: '2026-11-15T00:00:00.000Z',
        },
      },
    })

    it('should reject a meeting before two months and a week from the first publication', async () => {
      applicationModel.findOneOrThrow.mockResolvedValue(
        createMockApplication({
          answers: bankruptcyAnswers('2027-02-07T13:00:00.000Z'),
        }) as any,
      )

      await expect(
        service.submitRecallApplication(APPLICATION_ID, mockUser),
      ).rejects.toBeInstanceOf(BadRequestException)

      expect(
        logger.error.mock.calls[0][1].error.properties.fields.properties
          .divisionMeetingFields.properties.meetingDate.errors,
      ).toEqual([DIVISION_MEETING_MIN_DATE_MESSAGE])
      expect(advertService.createAdvert).not.toHaveBeenCalled()
    })
  })

  describe('addDivisionEnding', () => {
    // The fixtures schedule for 2026-05-05, so the clock is pinned to the
    // morning before.
    beforeEach(() => {
      pinClock('2026-05-04T10:00:00.000Z')
    })

    afterEach(() => {
      jest.useRealTimers()
    })

    const mockSubmittableEstate = () => {
      applicationModel.findOne.mockResolvedValue(
        createMockApplication({ settlement: createMockSettlement({}) }) as any,
      )
      advertModel.findOneOrThrow.mockResolvedValue({
        judgementDate: new Date('2026-03-15T00:00:00.000Z'),
      })
      advertModel.findOne.mockResolvedValue(null)
      advertService.createAdvert.mockResolvedValue({
        id: 'advert-789',
        settlement: { id: 'settlement-789' },
      })
    }

    it('should reject a same-day publication submitted after noon', async () => {
      pinClock('2026-05-05T20:00:00.000Z')
      mockSubmittableEstate()

      await expect(
        service.addDivisionEnding(
          APPLICATION_ID,
          createDivisionEndingBody(),
          mockUser,
        ),
      ).rejects.toThrow(PUBLISHING_DATE_CUTOFF_MESSAGE)

      expect(advertService.createAdvert).not.toHaveBeenCalled()
    })

    it('should reject a same-day publication at exactly noon', async () => {
      pinClock('2026-05-05T12:00:00.000Z')
      mockSubmittableEstate()

      await expect(
        service.addDivisionEnding(
          APPLICATION_ID,
          createDivisionEndingBody(),
          mockUser,
        ),
      ).rejects.toThrow(PUBLISHING_DATE_CUTOFF_MESSAGE)

      expect(advertService.createAdvert).not.toHaveBeenCalled()
    })

    it('should reject a publication date in the past', async () => {
      pinClock('2026-05-06T09:00:00.000Z')
      mockSubmittableEstate()

      await expect(
        service.addDivisionEnding(
          APPLICATION_ID,
          createDivisionEndingBody(),
          mockUser,
        ),
      ).rejects.toThrow(PUBLISHING_DATE_CUTOFF_MESSAGE)

      expect(advertService.createAdvert).not.toHaveBeenCalled()
    })

    it('should accept a same-day publication submitted before noon', async () => {
      pinClock('2026-05-05T11:59:59.999Z')
      mockSubmittableEstate()

      await service.addDivisionEnding(
        APPLICATION_ID,
        createDivisionEndingBody(),
        mockUser,
      )

      expect(advertService.createAdvert).toHaveBeenCalled()
    })

    it('should accept next-day publication submitted in the evening', async () => {
      pinClock('2026-05-04T20:00:00.000Z')
      mockSubmittableEstate()

      await service.addDivisionEnding(
        APPLICATION_ID,
        createDivisionEndingBody(),
        mockUser,
      )

      expect(advertService.createAdvert).toHaveBeenCalled()
    })

    it('should clone the current settlement with ending overrides instead of mutating the previous settlement', async () => {
      const settlement = createMockSettlement({
        declaredClaims: 12,
        endingDate: new Date('2026-04-20T00:00:00.000Z'),
      })
      const application = createMockApplication({
        applicationType: ApplicationTypeEnum.RECALL_DECEASED,
        settlement,
      })

      applicationModel.findOne.mockResolvedValue(application as any)
      advertModel.findOneOrThrow.mockResolvedValue({
        judgementDate: new Date('2026-03-15T00:00:00.000Z'),
      })
      advertService.createAdvert.mockResolvedValue({
        id: 'advert-789',
        settlement: { id: 'settlement-789' },
      })

      const body = {
        additionalText: 'Wrap up',
        content: '<p>Division ending content</p>',
        declaredClaims: 345,
        endingDate: new Date('2026-05-01T00:00:00.000Z'),
        scheduledAt: new Date('2026-05-05T00:00:00.000Z'),
        signature: {
          date: new Date('2026-05-01T00:00:00.000Z'),
          name: 'Lawyer',
          location: 'Akureyri',
          onBehalfOf: null,
        },
      }

      await service.addDivisionEnding(APPLICATION_ID, body, mockUser)

      const createAdvertCall = advertService.createAdvert.mock.calls[0][0]

      expect(createAdvertCall).toEqual(
        expect.objectContaining({
          applicationId: APPLICATION_ID,
          typeId: TypeIdEnum.DIVISION_ENDING,
          categoryId: CategoryDefaultIdEnum.DIVISION_ENDINGS,
          templateType: AdvertTemplateType.DIVISION_ENDING,
          title: 'Skiptalok - Original Settlement',
          settlement: {
            settlementType: SettlementType.DEFAULT,
            liquidatorName: 'Jane Liquidator',
            liquidatorLocation: 'Reykjavik',
            recallRequirementStatementLocation: 'Harbor 1',
            recallRequirementStatementType: 'LIQUIDATOR_LOCATION',
            name: 'Original Settlement',
            nationalId: '1111111111',
            address: 'Settlement Street 1',
            deadline: new Date('2026-03-01'),
            dateOfDeath: undefined,
            endingDate: new Date('2026-05-01T00:00:00.000Z'),
            declaredClaims: 345,
            companies: undefined,
          },
        }),
      )
      expect(createAdvertCall.settlementId).toBeUndefined()
      expect(settlement.update).not.toHaveBeenCalled()
      // The estate is closed when the advert publishes, not when it is created,
      // so that a rejected Skiptalok leaves room for a replacement.
      expect(application.update).toHaveBeenCalledWith({
        settlementId: 'settlement-789',
      })
    })

    it('should not mark the application as finished', async () => {
      const application = createMockApplication({
        applicationType: ApplicationTypeEnum.RECALL_DECEASED,
        settlement: createMockSettlement({}),
      })

      applicationModel.findOne.mockResolvedValue(application as any)
      advertModel.findOneOrThrow.mockResolvedValue({
        judgementDate: new Date('2026-03-15T00:00:00.000Z'),
      })
      advertService.createAdvert.mockResolvedValue({
        id: 'advert-789',
        settlement: { id: 'settlement-789' },
      })

      await service.addDivisionEnding(
        APPLICATION_ID,
        createDivisionEndingBody(),
        mockUser,
      )

      expect(application.update).not.toHaveBeenCalledWith(
        expect.objectContaining({ status: ApplicationStatusEnum.FINISHED }),
      )
    })

    it('should reject a second division ending while one is still live', async () => {
      const application = createMockApplication({
        applicationType: ApplicationTypeEnum.RECALL_DECEASED,
        settlement: createMockSettlement({}),
      })

      applicationModel.findOne.mockResolvedValue(application as any)
      advertModel.findOneOrThrow.mockResolvedValue({
        judgementDate: new Date('2026-03-15T00:00:00.000Z'),
      })
      // A Skiptalok that has been submitted but not yet published
      advertModel.findOne.mockResolvedValue({ id: 'live-division-ending' })

      await expect(
        service.addDivisionEnding(
          APPLICATION_ID,
          createDivisionEndingBody(),
          mockUser,
        ),
      ).rejects.toThrow('Estate already has a division ending advert')

      expect(advertService.createAdvert).not.toHaveBeenCalled()
    })

    it('should allow a new division ending once the previous one is rejected', async () => {
      const application = createMockApplication({
        applicationType: ApplicationTypeEnum.RECALL_DECEASED,
        settlement: createMockSettlement({}),
      })

      applicationModel.findOne.mockResolvedValue(application as any)
      advertModel.findOneOrThrow.mockResolvedValue({
        judgementDate: new Date('2026-03-15T00:00:00.000Z'),
      })
      // The rejected Skiptalok is excluded by the query, so nothing is found
      advertModel.findOne.mockResolvedValue(null)
      advertService.createAdvert.mockResolvedValue({
        id: 'advert-789',
        settlement: { id: 'settlement-789' },
      })

      await service.addDivisionEnding(
        APPLICATION_ID,
        createDivisionEndingBody(),
        mockUser,
      )

      expect(advertService.createAdvert).toHaveBeenCalled()
    })
  })

  describe('addDivisionMeeting', () => {
    // The fixture publishes on 2026-05-05 for a meeting on 2026-05-12; pinned
    // before it so the dates are open and the rejection below can only come
    // from the live Skiptalok.
    beforeEach(() => {
      pinClock('2026-05-04T10:00:00.000Z')
    })

    afterEach(() => {
      jest.useRealTimers()
    })

    it('should reject a division meeting once a division ending is live', async () => {
      const application = createMockApplication({
        applicationType: ApplicationTypeEnum.RECALL_BANKRUPTCY,
        settlement: createMockSettlement({}),
      })

      applicationModel.findOneOrThrow.mockResolvedValue(application as any)
      advertModel.findOne.mockResolvedValue({ id: 'live-division-ending' })

      await expect(
        service.addDivisionMeeting(
          APPLICATION_ID,
          {
            meetingDate: new Date('2026-05-12T14:00:00.000Z'),
            scheduledAt: new Date('2026-05-05T00:00:00.000Z'),
            meetingLocation: 'Reykjavik',
            additionalText: undefined,
            signature: {
              date: new Date('2026-05-01T00:00:00.000Z'),
              name: 'Lawyer',
              location: 'Akureyri',
              onBehalfOf: null,
            },
          } as any,
          mockUser,
        ),
      ).rejects.toThrow('Estate already has a division ending advert')

      expect(advertService.createAdvert).not.toHaveBeenCalled()
    })
  })
})
