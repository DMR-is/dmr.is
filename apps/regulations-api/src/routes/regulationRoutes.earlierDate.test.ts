import type { FastifyInstance } from 'fastify'
import { fastify as fast } from 'fastify'

import { getRegulation } from '../db/Regulation'
import { makePublishedPdf } from '../db/RegulationPdf'
import { regulationRoutes } from './regulationRoutes'

jest.mock('../db/Regulation', () => ({ getRegulation: jest.fn() }))
jest.mock('../db/RegulationPdf', () => ({
  isDraftPdfBody: jest.fn(),
  makeDraftPdf: jest.fn(),
  makePublishedPdf: jest.fn(),
}))

const mockGetRegulation = getRegulation as jest.Mock
const mockPublishedPdf = makePublishedPdf as jest.Mock

const DIFF_URL = '/regulation/0001-2020/d/2020-02-02/diff'

describe('the earlier date of a diff', () => {
  let app: FastifyInstance

  beforeEach(() => {
    mockGetRegulation.mockResolvedValue({ regulation: { title: 'T' } })
    mockPublishedPdf.mockResolvedValue({
      fileName: 'f',
      pdfContents: Buffer.from('%PDF'),
    })
    app = fast({ routerOptions: { ignoreTrailingSlash: true } })
    app.decorate('redis', null as never)
    app.register(regulationRoutes)
  })

  afterEach(() => app.close())

  it.each(['', '/', '/original', '/2020-01-01'])(
    'answers the data and the PDF when the path ends in diff%s',
    async (suffix) => {
      expect((await app.inject(DIFF_URL + suffix)).statusCode).toBe(200)
      const pdfUrl = `${DIFF_URL}${suffix.replace(/\/$/, '')}/pdf`
      expect((await app.inject(pdfUrl)).statusCode).toBe(200)
    },
  )

  it.each(['2020-13-45', 'yesterday', '2020-03-03'])(
    'answers 400 when it is %s',
    async (earlierDate) => {
      for (const url of [
        `${DIFF_URL}/${earlierDate}`,
        `${DIFF_URL}/${earlierDate}/pdf`,
      ]) {
        const res = await app.inject(url)
        expect(res.statusCode).toBe(400)
        expect(res.body).toBe('Invalid diffing date')
      }
      expect(mockGetRegulation).not.toHaveBeenCalled()
      expect(mockPublishedPdf).not.toHaveBeenCalled()
    },
  )
})
