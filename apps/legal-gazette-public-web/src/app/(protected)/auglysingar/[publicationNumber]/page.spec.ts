import { notFound, redirect } from 'next/navigation'

import { fetchQueryWithHandler } from '@dmr.is/trpc/client/server'

import RedirectToFirstPublication from './page'

jest.mock('next/navigation', () => ({
  notFound: jest.fn(),
  redirect: jest.fn(),
}))
jest.mock('@dmr.is/trpc/client/server', () => ({
  fetchQueryWithHandler: jest.fn(),
}))
jest.mock('#src/lib/trpc/client/server', () => ({
  trpc: {
    getPublicationById: {
      queryOptions: jest.fn((input) => input),
    },
  },
}))

const PUBLICATION_NUMBER = '20261228001'
const PUBLICATION_ID = '123e4567-e89b-42d3-a456-426614174000'

const mockFetch = fetchQueryWithHandler as unknown as jest.Mock

const openPage = (publicationNumber: string) =>
  RedirectToFirstPublication({ params: Promise.resolve({ publicationNumber }) })

describe('/auglysingar/[publicationNumber]', () => {
  beforeEach(() => {
    // Both work by throwing in Next.js, so nothing after them runs
    jest.mocked(redirect).mockImplementation((url) => {
      throw new Error(`NEXT_REDIRECT ${url}`)
    })
    jest.mocked(notFound).mockImplementation(() => {
      throw new Error('NEXT_NOT_FOUND')
    })
  })

  it('should redirect a publication number to version A', async () => {
    await expect(openPage(PUBLICATION_NUMBER)).rejects.toThrow(
      `NEXT_REDIRECT /auglysingar/${PUBLICATION_NUMBER}/A`,
    )
    expect(mockFetch).not.toHaveBeenCalled()
  })

  it('should redirect a publication id to its own number and version', async () => {
    mockFetch.mockResolvedValue({
      advert: { publicationNumber: PUBLICATION_NUMBER },
      publication: { version: 'B' },
    })

    await expect(openPage(PUBLICATION_ID)).rejects.toThrow(
      `NEXT_REDIRECT /auglysingar/${PUBLICATION_NUMBER}/B`,
    )
    expect(mockFetch).toHaveBeenCalledWith({ publicationId: PUBLICATION_ID })
  })

  it('should show not found when the publication id is unknown', async () => {
    // fetchQueryWithHandler calls notFound() itself when the API answers 404
    mockFetch.mockImplementation(async () => notFound())

    await expect(openPage(PUBLICATION_ID)).rejects.toThrow('NEXT_NOT_FOUND')
    expect(mockFetch).toHaveBeenCalledWith({ publicationId: PUBLICATION_ID })
    expect(redirect).not.toHaveBeenCalled()
  })

  it('should not show not found when the lookup fails', async () => {
    mockFetch.mockRejectedValue(new Error('API Error (503)'))

    await expect(openPage(PUBLICATION_ID)).rejects.toThrow('API Error (503)')
    expect(notFound).not.toHaveBeenCalled()
  })

  it('should show not found when the advert has no publication number', async () => {
    mockFetch.mockResolvedValue({
      advert: { publicationNumber: undefined },
      publication: { version: 'A' },
    })

    await expect(openPage(PUBLICATION_ID)).rejects.toThrow('NEXT_NOT_FOUND')
    expect(mockFetch).toHaveBeenCalledWith({ publicationId: PUBLICATION_ID })
    expect(redirect).not.toHaveBeenCalled()
  })
})
