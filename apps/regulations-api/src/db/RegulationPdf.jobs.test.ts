import { slugToName } from '@dmr.is/regulations-tools/utils'

import { fetchModifiedDate } from './Regulation'
import { makePublishedPdf } from './RegulationPdf'

jest.mock('@dmr.is/regulations-tools/utils', () => {
  const actual = jest.requireActual('@dmr.is/regulations-tools/utils')
  return { ...actual, slugToName: jest.fn(actual.slugToName) }
})
// No modified date means that the regulation does not exist, so nothing renders.
jest.mock('./Regulation', () => ({
  fetchModifiedDate: jest.fn().mockResolvedValue(undefined),
  getRegulation: jest.fn(),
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
