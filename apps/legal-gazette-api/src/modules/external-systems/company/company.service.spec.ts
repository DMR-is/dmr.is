import { Test } from '@nestjs/testing'

import { LOGGER_PROVIDER } from '@dmr.is/logging'

import { IAdvertService } from '#src/modules/advert/advert.service.interface'
import { ICommentService } from '#src/modules/comment/comment.service.interface'

import {
  CreateAdditionalAnnouncementsDto,
  RegisterCompanyFirmaskraDto,
  RegisterCompanyHlutafelagDto,
} from '../dto/external-systems.dto'
import { CompanyService } from './company.service'

const DATE = new Date('2026-06-10T00:00:00.000Z')

// "&", "<" and quotes in every text field, with a word per field to find it by
const typed = (field: string) => `${field} & "Vör" <b>`
const shown = (field: string) => `${field} &amp; &quot;Vör&quot; &lt;b&gt;`

const party = (field: string) => ({
  address: typed(`${field}Address`),
  jobTitle: typed(`${field}JobTitle`),
  name: typed(`${field}Name`),
  nationalId: typed(`${field}NationalId`),
  role: typed(`${field}Role`),
})

const partyFields = (field: string) => [
  `${field}Address`,
  `${field}JobTitle`,
  `${field}Name`,
  `${field}NationalId`,
  `${field}Role`,
]

const responsibleParty = {
  name: 'Hlutafélagaskrá',
  nationalId: '1234567890',
  signature: { date: DATE, location: 'Reykjavík', name: 'Jón Jónsson' },
}

describe('CompanyService', () => {
  const createAdvert = jest.fn()
  let service: CompanyService

  beforeEach(async () => {
    createAdvert.mockResolvedValue({ id: 'advert-123' })

    const module = await Test.createTestingModule({
      providers: [
        CompanyService,
        {
          provide: LOGGER_PROVIDER,
          useValue: {
            debug: jest.fn(),
            error: jest.fn(),
            info: jest.fn(),
            warn: jest.fn(),
          },
        },
        { provide: IAdvertService, useValue: { createAdvert } },
        {
          provide: ICommentService,
          useValue: { createStatusUpdateComment: jest.fn() },
        },
      ],
    }).compile()

    service = module.get(CompanyService)
  })

  const expectShownAsTyped = (fields: Array<string>) => {
    const { content } = createAdvert.mock.calls[0][0]

    for (const field of fields) {
      expect(content).toContain(shown(field))
    }
    expect(content).not.toContain('<b>')
  }

  it('shows the values of a new company as typed', async () => {
    const body: RegisterCompanyHlutafelagDto = {
      approvedDate: DATE,
      auditors: [party('auditor')],
      benefits: false,
      board: {
        appointedDate: DATE,
        executiveBoardMembers: [party('executive')],
        members: [party('member')],
      },
      capital: 500000,
      creators: [party('creator')],
      liquidationObligation: false,
      name: typed('name'),
      nationalId: typed('nationalId'),
      procurationHolders: [party('procuration')],
      purpose: typed('purpose'),
      registeredAddress: typed('registeredAddress'),
      responsibleParty,
      signature: typed('signature'),
    }

    await service.registerCompanyHlutafelag(body)

    expectShownAsTyped([
      'name',
      'nationalId',
      'purpose',
      'registeredAddress',
      'signature',
      ...partyFields('auditor'),
      ...partyFields('creator'),
      ...partyFields('executive'),
      ...partyFields('member'),
      ...partyFields('procuration'),
    ])
  })

  it('shows the values of a new firmaskrá registration as typed', async () => {
    const body: RegisterCompanyFirmaskraDto = {
      additionalProperties: [{ key: typed('key'), value: party('additional') }],
      approvedDate: DATE,
      creators: [party('creator')],
      firmWriting: typed('firmWriting'),
      name: typed('name'),
      nationalId: typed('nationalId'),
      procurationHolders: [party('procuration')],
      purpose: typed('purpose'),
      registeredAddress: typed('registeredAddress'),
      responsibleParty,
      taxMembership: typed('taxMembership'),
    }

    await service.registerCompanyFirmaskra(body)

    expectShownAsTyped([
      'firmWriting',
      'key',
      'name',
      'nationalId',
      'purpose',
      'registeredAddress',
      'taxMembership',
      ...partyFields('additional'),
      ...partyFields('creator'),
      ...partyFields('procuration'),
    ])
  })

  it('shows the values of an additional announcement as typed', async () => {
    const body: CreateAdditionalAnnouncementsDto = {
      announcementDate: DATE,
      announcements: [
        {
          announcementItems: ['A', 'B'],
          companyLocation: typed('companyLocation'),
          companyName: typed('companyName'),
          companyNationalId: typed('companyNationalId'),
        },
      ],
      responsibleParty,
    }

    await service.createAdditionalAnnouncements(body)

    expectShownAsTyped(['companyLocation', 'companyName', 'companyNationalId'])
  })
})
