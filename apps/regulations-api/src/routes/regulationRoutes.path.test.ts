import type { FastifyInstance } from 'fastify'
import { fastify as fast } from 'fastify'

import { getRegulation } from '../db/Regulation'
import { makePublishedPdf } from '../db/RegulationPdf'
import { createInMemoryRedis } from '../utils/inMemoryRedis.testing'
import { regulationRoutes } from './regulationRoutes'

jest.mock('../db/Regulation', () => ({ getRegulation: jest.fn() }))
jest.mock('../db/RegulationPdf', () => ({
  isDraftPdfBody: jest.fn(),
  makeDraftPdf: jest.fn(),
  makePublishedPdf: jest.fn(),
}))

const mockGetRegulation = getRegulation as jest.Mock
const mockPublishedPdf = makePublishedPdf as jest.Mock

// Stored PDFs and cached regulations are found by these exact paths.
const PDF_PATHS = [
  '0192-2016/original',
  '0192-2016/current',
  '0192-2016/diff',
  '0192-2016/d/2020-01-01',
  '0192-2016/d/2020-01-01/diff',
  '0192-2016/d/2020-01-01/diff/original',
  '0192-2016/d/2020-01-01/diff/2019-01-01',
]
const DATA_PATHS = [...PDF_PATHS, '0192-2016/on/2020-01-01']

describe('the path that identifies a regulation version', () => {
  let app: FastifyInstance

  beforeEach(() => {
    mockGetRegulation.mockResolvedValue({ regulation: { title: 'T' } })
    mockPublishedPdf.mockResolvedValue({
      fileName: 'f',
      pdfContents: Buffer.from('%PDF'),
    })
    app = fast({ routerOptions: { ignoreTrailingSlash: true } })
    app.decorate('redis', createInMemoryRedis().client)
    app.register(regulationRoutes, { prefix: '/api/v1' })
  })

  afterEach(() => app.close())

  it.each(PDF_PATHS)('is %s for its PDF', async (path) => {
    for (const suffix of ['/pdf', '/pdf/', '/pdf?a=b']) {
      await app.inject(`/api/v1/regulation/${path}${suffix}`)
      expect(mockPublishedPdf).toHaveBeenLastCalledWith(path, expect.anything())
    }
  })

  it.each(DATA_PATHS)('is %s for its data', async (path) => {
    await app.inject(`/api/v1/regulation/${path}`)
    expect(mockGetRegulation).toHaveBeenLastCalledWith(
      '0192/2016',
      expect.anything(),
      path,
    )
  })

  it('has the full four-digit number', async () => {
    await app.inject('/api/v1/regulation/192-2016/original/pdf')
    expect(mockPublishedPdf).toHaveBeenLastCalledWith(
      '0192-2016/original',
      expect.anything(),
    )
  })
})
