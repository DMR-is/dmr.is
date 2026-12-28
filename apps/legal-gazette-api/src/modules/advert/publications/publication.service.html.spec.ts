import { Model, ModelStatic } from 'sequelize'
import { Sequelize } from 'sequelize-typescript'

import { CACHE_MANAGER } from '@nestjs/cache-manager'
import { EventEmitter2 } from '@nestjs/event-emitter'
import { getModelToken } from '@nestjs/sequelize'
import { Test } from '@nestjs/testing'

import { LOGGER_PROVIDER } from '@dmr.is/logging'

import { UserContext } from '#src/core/context/user/user.context'
import { AdvertTemplateType } from '#src/core/enums/advert-template-type.enum'
import { AdvertVersionEnum } from '#src/core/enums/advert-version.enum'
import { AdvertModel } from '#src/models/advert.model'
import { AdvertPublicationModel } from '#src/models/advert-publication.model'
import { AdvertTypeFeeCodeModel } from '#src/models/advert-type-fee-code.model'
import { ApplicationModel } from '#src/models/application.model'
import { CaseModel } from '#src/models/case.model'
import { CategoryModel } from '#src/models/category.model'
import { CommentModel } from '#src/models/comment.model'
import { CommunicationChannelModel } from '#src/models/communication-channel.model'
import { CourtDistrictModel } from '#src/models/court-district.model'
import { FeeCodeModel } from '#src/models/fee-code.model'
import { ForeclosureModel } from '#src/models/foreclosure.model'
import { ForeclosurePropertyModel } from '#src/models/foreclosure-property.model'
import { SettlementModel } from '#src/models/settlement.model'
import { SignatureModel } from '#src/models/signature.model'
import { StatusModel } from '#src/models/status.model'
import { TBRTransactionModel } from '#src/models/tbr-transactions.model'
import { TypeModel } from '#src/models/type.model'
import { TypeCategoriesModel } from '#src/models/type-categories.model'
import { UserModel } from '#src/models/users.model'

import { PublicationService } from './publication.service'
import { IPublicationService } from './publication.service.interface'

// Never connects: `query` is replaced below, so the scopes and the SQL are the
// real ones and only the rows are made up.
const sequelize = new Sequelize({
  dialect: 'postgres',
  logging: false,
  models: [
    AdvertModel,
    AdvertPublicationModel,
    AdvertTypeFeeCodeModel,
    ApplicationModel,
    CaseModel,
    CategoryModel,
    CommentModel,
    CommunicationChannelModel,
    CourtDistrictModel,
    FeeCodeModel,
    ForeclosureModel,
    ForeclosurePropertyModel,
    SettlementModel,
    SignatureModel,
    StatusModel,
    TBRTransactionModel,
    TypeCategoriesModel,
    TypeModel,
    UserModel,
  ],
})

type Row = Record<string, unknown>
type Include = { as: string; model: ModelStatic<Model>; include?: Include[] }
type SelectOptions = { model: ModelStatic<Model>; include?: Include[] }

/** The row as the database returns it: only with the relations the query joins. */
const onlyJoined = (
  row: Row,
  model: ModelStatic<Model>,
  include: Include[] = [],
): Row =>
  Object.fromEntries(
    Object.entries(row).flatMap(([key, value]) => {
      if (!(key in model.associations)) return [[key, value]]

      const joined = include.find(({ as }) => as === key)
      if (!joined || !value) return []

      const nested = (child: Row) =>
        onlyJoined(child, joined.model, joined.include)
      return [
        [key, Array.isArray(value) ? value.map(nested) : nested(value as Row)],
      ]
    }),
  )

const publishedAt = new Date('2030-01-10T09:00:00.000Z')

const publicationRow = (overrides: Row = {}): Row => ({
  id: 'pub-1',
  advertId: 'advert-1',
  scheduledAt: publishedAt,
  publishedAt,
  versionNumber: 1,
  pdfUrl: null,
  publishedHtml: null,
  ...overrides,
})

const advertRow = (overrides: Row = {}): Row => ({
  id: 'advert-1',
  legacyId: null,
  legacyHtml: null,
  templateType: AdvertTemplateType.COMMON,
  title: 'Auglýsing',
  publicationNumber: '20300110001',
  content: '<p>Meginmál</p>',
  additionalText: null,
  judgementDate: new Date('2029-12-06T00:00:00.000Z'),
  divisionMeetingDate: new Date('2030-02-10T14:00:00.000Z'),
  divisionMeetingLocation: 'Skrifstofa skiptastjóra',
  category: { id: 'category-1', title: 'Innkallanir', slug: 'innkallanir' },
  type: { id: 'type-1', title: 'Innköllun', slug: 'innkollun' },
  courtDistrict: {
    id: 'court-1',
    title: 'Héraðsdómur Reykjavíkur',
    possessiveTitle: 'Héraðsdóms Reykjavíkur',
  },
  settlement: {
    id: 'settlement-1',
    name: 'Þrotabú ehf.',
    nationalId: '1234567890',
    address: 'Einhversstaðar 1',
    liquidatorName: 'Lögmaður',
    liquidatorLocation: 'Reykjavík',
    deadline: new Date('2030-03-10T00:00:00.000Z'),
    endingDate: new Date('2030-01-05T00:00:00.000Z'),
  },
  signature: {
    id: 'signature-1',
    name: 'Undirritandi',
    location: 'Akureyri',
    date: publishedAt,
  },
  foreclosure: {
    id: 'foreclosure-1',
    foreclosureAddress: 'Uppboðsstaður 2',
    foreclosureDate: new Date('2030-02-20T10:00:00.000Z'),
    properties: [
      {
        id: 'property-1',
        propertyName: 'Fasteign 3',
        propertyNumber: 'F1234567',
        propertyTotalPrice: 1000000,
        claimant: 'Gerðarbeiðandi',
        respondent: 'Gerðarþoli',
      },
    ],
  },
  publications: [publicationRow()],
  ...overrides,
})

describe('PublicationService - the HTML of published versions', () => {
  let service: IPublicationService
  let query: jest.SpyInstance

  /** Answers the service's queries from one advert. */
  const databaseHas = (advert: Row) => {
    query.mockImplementation(async (_sql, options: SelectOptions) => {
      const { model, include } = options
      const publications = advert.publications as Row[]
      const row =
        model.name === AdvertModel.name
          ? advert
          : { ...publications[0], advert }

      return model.build(onlyJoined(row, model, include), {
        raw: true,
        isNewRecord: false,
        include: include as never,
      })
    })
  }

  beforeEach(async () => {
    query = jest.spyOn(sequelize, 'query')

    const module = await Test.createTestingModule({
      providers: [
        PublicationService,
        { provide: getModelToken(AdvertModel), useValue: AdvertModel },
        {
          provide: getModelToken(AdvertPublicationModel),
          useValue: AdvertPublicationModel,
        },
        { provide: CACHE_MANAGER, useValue: {} },
        { provide: LOGGER_PROVIDER, useValue: { error: jest.fn() } },
        { provide: EventEmitter2, useValue: {} },
        { provide: UserContext, useValue: {} },
      ],
    }).compile()
    service = module.get<IPublicationService>(PublicationService)
  })

  afterAll(() => sequelize.close())

  it('makes the HTML of a legacy advert from its cleaned legacy HTML', async () => {
    databaseHas(
      advertRow({
        legacyId: 'legacy-1',
        legacyHtml: '<p>Eldri auglýsing</p><script>x()</script>',
      }),
    )

    const [version] =
      await service.getPublishedPublicationsByAdvertId('advert-1')

    expect(version.html).toContain('Eldri auglýsing')
    expect(version.html).not.toContain('script')
  })

  it.each([
    [AdvertTemplateType.COMMON, ['Meginmál']],
    [AdvertTemplateType.ADDITIONAL_ANNOUNCEMENT, ['Meginmál']],
    [
      AdvertTemplateType.RECALL_BANKRUPTCY,
      ['Þrotabú ehf.', 'Héraðsdóms Reykjavíkur'],
    ],
    [AdvertTemplateType.RECALL_DECEASED, ['Þrotabú ehf.']],
    [AdvertTemplateType.DIVISION_MEETING_BANKRUPTCY, ['Þrotabú ehf.']],
    [AdvertTemplateType.DIVISION_MEETING_DECEASED, ['Þrotabú ehf.']],
    [
      AdvertTemplateType.DIVISION_ENDING,
      ['Þrotabú ehf.', 'Héraðsdóms Reykjavíkur'],
    ],
    [AdvertTemplateType.FORECLOSURE, ['Uppboðsstaður 2', 'Fasteign 3']],
  ])(
    'makes the same HTML as the page of a %s advert',
    async (templateType, parts) => {
      databaseHas(advertRow({ templateType }))

      const [version] =
        await service.getPublishedPublicationsByAdvertId('advert-1')
      const page = await service.getPublicationByNumberAndVersion(
        '20300110001',
        AdvertVersionEnum.A,
      )

      for (const part of ['Undirritandi', ...parts]) {
        expect(version.html).toContain(part)
      }
      expect(version.html).toBe(page.html)
    },
  )

  it('makes the HTML of each version with its own number', async () => {
    databaseHas(
      advertRow({
        publications: [
          publicationRow(),
          publicationRow({ id: 'pub-2', versionNumber: 2 }),
        ],
      }),
    )

    const [first, second] =
      await service.getPublishedPublicationsByAdvertId('advert-1')

    expect(first.html).toContain('20300110001A')
    expect(second.html).toContain('20300110001B')
  })

  it('uses the saved HTML when the version has it', async () => {
    const saved = '<p>Vistuð útgáfa</p>'
    databaseHas(
      advertRow({ publications: [publicationRow({ publishedHtml: saved })] }),
    )

    const [version] =
      await service.getPublishedPublicationsByAdvertId('advert-1')

    expect(version.html).toBe(saved)
  })

  it('asks the database for published versions only', async () => {
    databaseHas(advertRow())

    await service.getPublishedPublicationsByAdvertId('advert-1')

    const sql: string = query.mock.calls[0][0]
    expect(sql.match(/JOIN "advert_publication"/g)).toHaveLength(1)
    expect(sql).toMatch(
      /INNER JOIN "advert_publication" AS "publications" ON [^)]*"publications"\."publishedAt" IS NOT NULL/,
    )
  })
})
