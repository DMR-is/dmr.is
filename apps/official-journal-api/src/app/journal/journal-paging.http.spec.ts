/**
 * Page sizes over HTTP, through the same validation pipe as `main.ts`: the
 * query parameters arrive here as they do in production.
 */
import request from 'supertest'

import type { INestApplication } from '@nestjs/common'
import { VersioningType } from '@nestjs/common'
import { Test } from '@nestjs/testing'

import { LOGGER_PROVIDER } from '@dmr.is/logging'
import {
  CaseListService,
  ICaseListService,
  IJournalService,
  IReindexRunnerService,
  MockRunnerService,
} from '@dmr.is/ojoi-modules'
import { ExceptionFactoryPipe } from '@dmr.is/pipelines'
import { ResultWrapper } from '@dmr.is/types'

import { JournalController } from './journal.controller'
import { LeanSearchTrackingService } from './lean-search-tracking.service'

import { Client } from '@opensearch-project/opensearch'

const TOTAL = 250
const LABEL = { id: 'id-1', title: 'Titill', slug: 'titill' }

describe('JournalController paging over HTTP', () => {
  let app: INestApplication
  const logger = {
    debug: jest.fn(),
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  }
  const caseModel = { findAndCountAll: jest.fn() }
  const getCategories = jest.fn()

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [JournalController],
      providers: [
        { provide: IJournalService, useValue: { getCategories } },
        {
          provide: ICaseListService,
          useValue: new CaseListService(logger as never, caseModel as never),
        },
        { provide: IReindexRunnerService, useClass: MockRunnerService },
        { provide: LOGGER_PROVIDER, useValue: logger },
        { provide: Client, useValue: { search: jest.fn() } },
        { provide: LeanSearchTrackingService, useValue: { track: jest.fn() } },
      ],
    }).compile()

    app = module.createNestApplication()
    app.useGlobalPipes(ExceptionFactoryPipe())
    app.setGlobalPrefix('api')
    app.enableVersioning({ type: VersioningType.URI })
    await app.init()
  }, 60000)

  afterAll(async () => {
    await app?.close()
  })

  beforeEach(() => {
    caseModel.findAndCountAll.mockImplementation(
      async ({ limit, offset }: { limit: number; offset: number }) => ({
        rows: Array.from({ length: TOTAL }, (_, index) => ({
          id: `case-${index + 1}`,
          status: LABEL,
          communicationStatus: LABEL,
          involvedParty: LABEL,
          department: LABEL,
          advertType: LABEL,
          advertTitle: 'um gjaldskrá',
        })).slice(offset, offset + limit),
        count: TOTAL,
      }),
    )
    getCategories.mockResolvedValue(ResultWrapper.ok({ categories: [] }))
  })

  const getCases = (query: { page?: string; pageSize?: string }) =>
    request(app.getHttpServer()).get('/api/v1/cases').query(query).expect(200)

  it.each([
    { query: {}, rows: 10, totalPages: 25 },
    { query: { pageSize: '100' }, rows: 100, totalPages: 3 },
    { query: { pageSize: '101' }, rows: 100, totalPages: 3 },
  ])(
    'returns $rows cases in progress for $query',
    async ({ query, rows, totalPages }) => {
      const { body } = await getCases(query)

      expect(body.cases).toHaveLength(rows)
      expect(body.paging).toMatchObject({ page: 1, pageSize: rows, totalPages })
    },
  )

  it('starts page 2 at the case after the last one on page 1', async () => {
    const { body } = await getCases({ page: '2', pageSize: '101' })

    expect(body.cases[0].id).toBe('case-101')
    expect(body.paging).toMatchObject({ page: 2, pageSize: 100 })
  })

  it('asks for 1000 categories when the page size is 1000', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/categories')
      .query({ pageSize: '1000' })
      .expect(200)

    expect(getCategories).toHaveBeenCalledWith(
      expect.objectContaining({ pageSize: 1000 }),
    )
  })
})
