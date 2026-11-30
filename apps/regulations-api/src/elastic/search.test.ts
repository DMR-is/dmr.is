import { describeSearchError, searchElastic, USER_QUERY_FLAGS } from './search'

import type { ApiResponse, Client } from '@opensearch-project/opensearch'
import { errors } from '@opensearch-project/opensearch'

const clientWith = (search: jest.Mock) => ({ search }) as unknown as Client

const responseError = (statusCode: number, body: unknown) =>
  new errors.ResponseError({
    body,
    statusCode,
    headers: {},
    warnings: null,
    meta: {} as ApiResponse['meta'],
  } as ApiResponse)

/** The shape OpenSearch answers a query its shards reject with. */
const shardFailure = (rootReason: string, status = 400) => ({
  status,
  error: {
    type: 'search_phase_execution_exception',
    reason: 'all shards failed',
    root_cause: [{ type: 'query_shard_exception', reason: rootReason }],
  },
})

const noHits = () =>
  jest.fn().mockResolvedValue({
    body: { hits: { hits: [], total: { value: 0 } } },
  })

describe('searchElastic', () => {
  let consoleError: jest.SpyInstance

  beforeEach(() => {
    consoleError = jest
      .spyOn(console, 'error')
      .mockImplementation(() => undefined)
  })

  afterEach(() => {
    consoleError.mockRestore()
  })

  it('answers a failed search as an empty result flagged searchUnavailable', async () => {
    const search = jest
      .fn()
      .mockRejectedValue(
        responseError(503, shardFailure('no shard available', 503)),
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
        statusCode: 503,
        type: 'search_phase_execution_exception',
        reason: 'all shards failed',
        message:
          'search_phase_execution_exception: [query_shard_exception] Reason: no shard available',
      },
      { query: expect.objectContaining({ q: 'veiðar' }) },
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
      expect.anything(),
    )
  })

  it('logs only the known query keys, with q cleaned and capped', async () => {
    const search = jest
      .fn()
      .mockRejectedValue(new errors.ConnectionError('connect ECONNREFUSED'))

    await searchElastic(clientWith(search), {
      q: '  VEIÐAR ' + 'x'.repeat(500),
      iA: 'true',
      // an unexpected key a caller might send
      ...({ token: 'secret' } as object),
    })

    const [, , { query }] = consoleError.mock.calls[0]
    expect(query).not.toHaveProperty('token')
    expect(query.iA).toBe('true')
    expect(query.q).toMatch(/^veiðar x+$/)
    expect(query.q).toHaveLength(200)
  })

  it('leaves the flag off a successful search, even with no hits', async () => {
    const search = noHits()

    const results = await searchElastic(clientWith(search), { q: 'veiðar' })

    expect(results).not.toHaveProperty('searchUnavailable')
    expect(results.totalItems).toBe(0)
    expect(consoleError).not.toHaveBeenCalled()
  })

  it('sends the user text as a simple_query_string, never a query_string', async () => {
    const search = noHits()

    await searchElastic(clientWith(search), { q: '*veið /re.*/ title:x (' })

    const body = JSON.stringify(search.mock.calls[0][0].body)
    expect(body).toContain('"simple_query_string"')
    expect(body).toContain(`"flags":"${USER_QUERY_FLAGS}"`)
    expect(body).not.toContain('"query_string"')
  })

  it('keeps the regulation-name lookup for a number/year word', async () => {
    const search = noHits()

    await searchElastic(clientWith(search), { q: '123/2020' })

    const body = JSON.stringify(search.mock.calls[0][0].body)
    expect(body).toContain('"query":"\\"123-2020\\""')
    expect(body).toContain('"query":"\\"0123/2020\\""')
  })
})

describe('describeSearchError', () => {
  it('keeps the root cause the top-level reason hides', () => {
    expect(
      describeSearchError(
        responseError(400, shardFailure('Failed to parse query [foo(]')),
      ),
    ).toMatchObject({
      reason: 'all shards failed',
      message: expect.stringContaining('Failed to parse query [foo(]'),
    })
  })

  it('keeps a plain-string error reason', () => {
    expect(
      describeSearchError(responseError(503, { error: 'unavailable' })),
    ).toEqual({
      name: 'ResponseError',
      statusCode: 503,
      type: undefined,
      reason: 'unavailable',
      message: 'Response Error',
    })
  })

  it('describes a non-Error throw', () => {
    expect(describeSearchError('boom')).toEqual({ message: 'boom' })
  })
})
