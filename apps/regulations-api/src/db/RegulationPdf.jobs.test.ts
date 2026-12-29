import { slugToName } from '@dmr.is/regulations-tools/utils'

import { QueueFullError } from '../utils/job-queue'
import { fetchModifiedDate, getRegulation } from './Regulation'
import { makeDraftPdf, makePublishedPdf } from './RegulationPdf'

jest.mock('@dmr.is/regulations-tools/utils', () => {
  const actual = jest.requireActual('@dmr.is/regulations-tools/utils')
  return { ...actual, slugToName: jest.fn(actual.slugToName) }
})
// No modified date means that the regulation does not exist, so nothing renders.
jest.mock('./Regulation', () => ({
  fetchModifiedDate: jest.fn().mockResolvedValue(undefined),
  getRegulation: jest.fn(),
}))
// Nothing renders here, so the render queue can be full in every test.
jest.mock('../utils/job-queue', () => {
  const { QueueFullError } = jest.requireActual('../utils/job-queue')
  return {
    QueueFullError,
    createQueue: () => () => Promise.reject(new QueueFullError()),
  }
})
jest.mock('../utils/cleanup-process', () => ({
  cleanupInProcess: jest.fn(async (input) => input),
}))
jest.mock('@aws-sdk/client-s3', () => ({
  GetObjectCommand: jest.fn(),
  PutObjectCommand: jest.fn(),
  S3Client: jest.fn(() => ({
    send: jest.fn().mockRejectedValue({ name: 'NoSuchKey' }),
  })),
}))

const mockSlugToName = slugToName as jest.Mock
const mockFetchModifiedDate = fetchModifiedDate as jest.Mock

type PdfOpts = Parameters<typeof makePublishedPdf>[1]
const opts = { name: '0001-2020', date: 'current' } as PdfOpts

describe('makePublishedPdf jobs', () => {
  beforeEach(() => mockFetchModifiedDate.mockClear())

  it('shares a running job between requests for the same path', async () => {
    const first = makePublishedPdf('shared', opts)
    expect(makePublishedPdf('shared', opts)).toBe(first)
    await first
    expect(mockFetchModifiedDate).toHaveBeenCalledTimes(1)
  })

  it('starts a new job after the last one finished', async () => {
    await makePublishedPdf('finished', opts)
    await makePublishedPdf('finished', opts)
    expect(mockFetchModifiedDate).toHaveBeenCalledTimes(2)
  })

  it('starts a new job after the last one failed', async () => {
    mockSlugToName.mockImplementationOnce(() => {
      throw new Error('failed job')
    })
    await expect(makePublishedPdf('failed', opts)).rejects.toThrow('failed job')
    await expect(makePublishedPdf('failed', opts)).resolves.toEqual({})
  })
})

describe('a full render queue', () => {
  it('is passed on for a published PDF', async () => {
    mockFetchModifiedDate.mockResolvedValueOnce('2020-01-01T08:00:00')
    jest.mocked(getRegulation).mockResolvedValue({
      regulation: { title: 'T', text: '', appendixes: [] } as never,
    })
    await expect(makePublishedPdf('full', opts)).rejects.toBeInstanceOf(
      QueueFullError,
    )
  })

  it('is passed on for a draft PDF', async () => {
    await expect(
      makeDraftPdf({ title: 'T', text: '<p>x</p>' }),
    ).rejects.toBeInstanceOf(QueueFullError)
  })
})
