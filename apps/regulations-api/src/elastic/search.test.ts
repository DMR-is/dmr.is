import { describeSearchError, searchElastic } from './search'

import { ApiResponse, Client, errors } from '@opensearch-project/opensearch'

const clientWith = (search: jest.Mock) => ({ search }) as unknown as Client

const responseError = (statusCode: number, body: unknown) =>
  new errors.ResponseError({
    body,
    statusCode,
    headers: {},
    warnings: null,
    meta: {} as ApiResponse['meta'],
  } as ApiResponse)

describe('searchElastic', () => {
  let consoleError: jest.SpyInstance

  beforeEach(() => {
    consoleError = jest.spyOn(console, 'error').mockImplementation(() => undefined)
  })

  afterEach(() => {
    consoleError.mockRestore()
  })

  it('answers a failed search as an empty result flagged searchUnavailable', async () => {
    const search = jest.fn().mockRejectedValue(
      responseError(400, {
        error: {
          type: 'search_phase_execution_exception',
          reason: 'Failed to parse query',
        },
      }),
    )

    const results = await searchElastic(clientWith(search), { q: 'veiðar' })

    expect(results).toEqual({
      page: 1,
      perPage: expect.any(Number),
      totalPages: 0,
      totalItems: 0,
      data: [],
      searchUnavailable: true,
    })
    expect(consoleError).toHaveBeenCalledWith(
      'Regulation search failed',
      {
        name: 'ResponseError',
        statusCode: 400,
        type: 'search_phase_execution_exception',
        reason: 'Failed to parse query',
      },
      { query: { q: 'veiðar' } },
    )
  })

  it('flags a connection failure the same way', async () => {
    const search = jest
      .fn()
      .mockRejectedValue(new errors.ConnectionError('connect ECONNREFUSED'))

    const results = await searchElastic(clientWith(search), { q: 'veiðar' })

    expect(results.searchUnavailable).toBe(true)
    expect(results.data).toEqual([])
    expect(consoleError).toHaveBeenCalledWith(
      'Regulation search failed',
      { name: 'ConnectionError', message: 'connect ECONNREFUSED' },
      { query: { q: 'veiðar' } },
    )
  })

  it('leaves the flag off a successful search, even with no hits', async () => {
    const search = jest.fn().mockResolvedValue({
      body: { hits: { hits: [], total: { value: 0 } } },
    })

    const results = await searchElastic(clientWith(search), { q: 'veiðar' })

    expect(results).not.toHaveProperty('searchUnavailable')
    expect(results.totalItems).toBe(0)
    expect(consoleError).not.toHaveBeenCalled()
  })
})

describe('describeSearchError', () => {
  it('keeps a plain-string error reason', () => {
    expect(
      describeSearchError(responseError(503, { error: 'unavailable' })),
    ).toEqual({
      name: 'ResponseError',
      statusCode: 503,
      type: undefined,
      reason: 'unavailable',
    })
  })

  it('describes a non-Error throw', () => {
    expect(describeSearchError('boom')).toEqual({ message: 'boom' })
  })
})
