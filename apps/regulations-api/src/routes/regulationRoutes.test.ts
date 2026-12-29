import type { FastifyInstance } from 'fastify'
import { fastify as fast } from 'fastify'
import { gunzipSync } from 'zlib'

import { getRegulation } from '../db/Regulation'
import { makeDraftPdf, makePublishedPdf } from '../db/RegulationPdf'
import { QueueFullError } from '../utils/job-queue'
import { DRAFT_PDF_BODY_LIMIT, regulationRoutes } from './regulationRoutes'

import fastifyCompress from '@fastify/compress'

jest.mock('../db/Regulation', () => ({ getRegulation: jest.fn() }))
jest.mock('../db/RegulationPdf', () => ({
  isDraftPdfBody: jest.requireActual('../db/RegulationPdf').isDraftPdfBody,
  makeDraftPdf: jest.fn(),
  makePublishedPdf: jest.fn(),
}))

const mockGetRegulation = getRegulation as jest.Mock
const mockDraftPdf = makeDraftPdf as jest.Mock
const mockPublishedPdf = makePublishedPdf as jest.Mock

const DATA_URLS = [
  '/regulation/0001-2020/original',
  '/regulation/0001-2020/current',
  '/regulation/0001-2020/diff',
  '/regulation/0001-2020/d/2020-01-01',
  '/regulation/0001-2020/on/2020-01-01',
  '/regulation/0001-2020/d/2020-01-01/diff',
  '/regulation/0001-2020/d/2020-01-01/diff/original',
]
const DATA_URL = '/regulation/0001-2020/original'
const PDF_URLS = [
  '/regulation/0001-2020/original/pdf',
  '/regulation/0001-2020/current/pdf',
  '/regulation/0001-2020/diff/pdf',
  '/regulation/0001-2020/d/2020-01-01/pdf',
  '/regulation/0001-2020/d/2020-01-01/diff/pdf',
  '/regulation/0001-2020/d/2020-01-01/diff/original/pdf',
]
const DRAFT_URL = '/regulation/generate-pdf'

describe('regulationRoutes', () => {
  let app: FastifyInstance

  beforeEach(() => {
    jest.resetAllMocks()
    app = fast()
    app.decorate('redis', null as never)
    app.register(fastifyCompress, { global: true })
    app.register(regulationRoutes)
  })

  afterEach(() => app.close())

  it.each(DATA_URLS)('GET %s answers with the regulation', async (url) => {
    mockGetRegulation.mockResolvedValue({ regulation: { title: 'T' } })
    const res = await app.inject(url)
    expect(res.statusCode).toBe(200)
    expect(res.json()).toEqual({ title: 'T' })
  })

  // Compression finishes after the handler does, so this fails if a handler
  // stops returning the reply that Fastify has to wait for.
  it.each(DATA_URLS)('GET %s answers with a compressed body', async (url) => {
    const regulation = { title: 'T'.repeat(5000) }
    mockGetRegulation.mockResolvedValue({ regulation })
    const res = await app.inject({
      url,
      headers: { 'accept-encoding': 'gzip' },
    })
    expect(res.statusCode).toBe(200)
    expect(res.headers['content-encoding']).toBe('gzip')
    expect(JSON.parse(gunzipSync(res.rawPayload).toString())).toEqual(
      regulation,
    )
  })

  it.each(DATA_URLS)(
    'GET %s answers 500 when the lookup throws',
    async (url) => {
      mockGetRegulation.mockRejectedValue(new Error('lookup'))
      expect((await app.inject(url)).statusCode).toBe(500)
    },
  )

  it('answers 500 when the lookup reports a failure', async () => {
    mockGetRegulation.mockResolvedValue({ error: 'ARGH' })
    const res = await app.inject(DATA_URL)
    expect(res.statusCode).toBe(500)
    expect(res.json()).toEqual({ error: 'Internal server error' })
  })

  it('answers 404 when there is no regulation', async () => {
    mockGetRegulation.mockResolvedValue({})
    expect((await app.inject(DATA_URL)).statusCode).toBe(404)
  })

  it.each(PDF_URLS)('GET %s answers with the PDF', async (url) => {
    mockPublishedPdf.mockResolvedValue({
      fileName: 'f',
      pdfContents: Buffer.from('%PDF'),
    })
    const res = await app.inject(url)
    expect(res.statusCode).toBe(200)
    expect(res.headers['content-type']).toBe('application/pdf')
    expect(res.body).toBe('%PDF')
  })

  it.each(PDF_URLS)(
    'GET %s answers 500 when the render throws',
    async (url) => {
      mockPublishedPdf.mockRejectedValue(new Error('render'))
      expect((await app.inject(url)).statusCode).toBe(500)
    },
  )

  it.each(PDF_URLS)(
    'GET %s answers 503 when the queue is full',
    async (url) => {
      mockPublishedPdf.mockRejectedValue(new QueueFullError())
      const res = await app.inject(url)
      expect(res.statusCode).toBe(503)
      expect(res.json()).toEqual({ error: 'Too many PDFs in progress' })
    },
  )

  describe('draft PDF', () => {
    const post = (payload: object) =>
      app.inject({ method: 'POST', url: DRAFT_URL, payload })

    it('renders a body of strings', async () => {
      mockDraftPdf.mockResolvedValue({
        fileName: 'f',
        pdfContents: Buffer.from('%PDF'),
      })
      const res = await post({
        title: 't',
        text: '<p>x</p>',
        name: null,
        appendixes: [{ title: 'a', text: 'b' }],
      })
      expect(res.statusCode).toBe(200)
      expect(res.headers['content-type']).toBe('application/pdf')
      expect(res.body).toBe('%PDF')
    })

    it('renders a body over the 1 MiB default', async () => {
      mockDraftPdf.mockResolvedValue({
        fileName: 'f',
        pdfContents: Buffer.from('%PDF'),
      })
      const res = await post({ title: 't', text: 'a'.repeat(1.4 * 1024 ** 2) })
      expect(res.statusCode).toBe(200)
    })

    it('answers 413 when the body is over the limit', async () => {
      const res = await post({
        title: 't',
        text: 'a'.repeat(DRAFT_PDF_BODY_LIMIT),
      })
      expect(res.statusCode).toBe(413)
      expect(mockDraftPdf).not.toHaveBeenCalled()
    })

    it('answers 500 when the render throws', async () => {
      mockDraftPdf.mockRejectedValue(new Error('render'))
      expect((await post({ title: 't', text: 'x' })).statusCode).toBe(500)
    })

    it('answers 503 when the queue is full', async () => {
      mockDraftPdf.mockRejectedValue(new QueueFullError())
      const res = await post({ title: 't', text: 'x' })
      expect(res.statusCode).toBe(503)
      expect(res.json()).toEqual({ error: 'Too many PDFs in progress' })
    })

    it.each([
      { title: {}, text: 'x' },
      { title: 't', text: ['x'] },
      { title: 't', text: 'x', appendixes: [{ title: {}, text: 'x' }] },
    ])('answers 400 when a field is not text: %j', async (payload) => {
      expect((await post(payload)).statusCode).toBe(400)
      expect(mockDraftPdf).not.toHaveBeenCalled()
    })
  })
})
