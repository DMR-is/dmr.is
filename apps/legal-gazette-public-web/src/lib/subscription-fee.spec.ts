import { FEE_TIMEOUT_MS, getSubscriptionFee } from './subscription-fee'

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

  // The amount is always shown. Without an answer from the API the pages
  // fall back to the API's own default, the price billed when nothing sets it
  it('falls back to the default fee when the API fails', async () => {
    mockFetchQuery.mockRejectedValue(new Error('Not Found'))

    await expect(getSubscriptionFee()).resolves.toBe('4.500')
  })

  it.each([null, Number.NaN, Number.POSITIVE_INFINITY, 0, -4500, 4500.5])(
    'falls back to the default fee when the API gives amount %p',
    async (amount) => {
      mockFetchQuery.mockResolvedValue({ amount })

      await expect(getSubscriptionFee()).resolves.toBe('4.500')
    },
  )

  it('still shows a fee that arrives just inside the timeout', async () => {
    jest.useFakeTimers()
    mockFetchQuery.mockReturnValue(
      new Promise((resolve) =>
        setTimeout(() => resolve({ amount: 5100 }), FEE_TIMEOUT_MS - 1),
      ),
    )

    const fee = getSubscriptionFee()
    await jest.advanceTimersByTimeAsync(FEE_TIMEOUT_MS - 1)

    await expect(fee).resolves.toBe('5.100')
  })

  // The pages that show the fee wait for it, so a stalled API must not
  // hold them: they render with the default fee instead
  it('falls back to the default fee when the API does not answer within the timeout', async () => {
    jest.useFakeTimers()
    mockFetchQuery.mockReturnValue(new Promise(() => undefined))
    let settled = false

    const fee = getSubscriptionFee().finally(() => {
      settled = true
    })
    await jest.advanceTimersByTimeAsync(FEE_TIMEOUT_MS - 1)
    expect(settled).toBe(false)
    await jest.advanceTimersByTimeAsync(1)

    await expect(fee).resolves.toBe('4.500')
  })

  it('waits two seconds at most', () => {
    expect(FEE_TIMEOUT_MS).toBe(2000)
  })
})
