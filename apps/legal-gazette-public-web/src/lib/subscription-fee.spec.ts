import { getSubscriptionFee } from './subscription-fee'

const mockFetchQuery = jest.fn()

jest.mock('server-only', () => ({}), { virtual: true })
jest.mock('@dmr.is/logging-next', () => ({
  getLogger: () => ({ warn: jest.fn() }),
}))
jest.mock('@dmr.is/trpc/client/server', () => ({
  getQueryClient: () => ({ fetchQuery: mockFetchQuery }),
}))
jest.mock('./trpc/client/server', () => ({
  trpc: { getSubscriptionFee: { queryOptions: () => ({}) } },
}))

describe('getSubscriptionFee', () => {
  afterEach(() => {
    jest.useRealTimers()
    mockFetchQuery.mockReset()
  })

  it('formats the amount the API returns', async () => {
    mockFetchQuery.mockResolvedValue({ amount: 5100 })

    await expect(getSubscriptionFee()).resolves.toBe('5.100')
  })

  it('gives null when the API fails', async () => {
    mockFetchQuery.mockRejectedValue(new Error('Not Found'))

    await expect(getSubscriptionFee()).resolves.toBeNull()
  })

  // The pages that show the fee wait for it, so a stalled API must not
  // hold them: they render without the amount instead
  it('gives null when the API does not answer in time', async () => {
    jest.useFakeTimers()
    mockFetchQuery.mockReturnValue(new Promise(() => undefined))

    const fee = getSubscriptionFee()
    await jest.advanceTimersByTimeAsync(5000)

    await expect(fee).resolves.toBeNull()
  })
})
