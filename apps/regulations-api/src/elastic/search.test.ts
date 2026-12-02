import {
  describeSearchError,
  escapeUserWords,
  LOGGED_QUERY_LENGTH,
  MAX_QUERY_TOKENS,
  MAX_RESULT_WINDOW,
  searchElastic,
  truncateToTokens,
} from './search'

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

/** The user-text `query_string` (the one on `title^23`) sent to the index. */
const userQueryOf = (search: jest.Mock): string => {
  const find = (node: unknown): string | undefined => {
    if (!node || typeof node !== 'object') return undefined
    const qs = (node as { query_string?: { query: string; fields: string[] } })
      .query_string
    if (qs?.fields.includes('title^23')) return qs.query
    for (const child of Object.values(node)) {
      const found = find(child)
      if (found !== undefined) return found
    }
    return undefined
  }
  return find(search.mock.calls[0][0].body) as string
}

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
      expect.objectContaining({
        name: 'ConnectionError',
        message: 'connect ECONNREFUSED',
      }),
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
    expect(query.q).toHaveLength(LOGGED_QUERY_LENGTH)
  })

  it('leaves the flag off a successful search, even with no hits', async () => {
    const search = noHits()

    const results = await searchElastic(clientWith(search), { q: 'veiðar' })

    expect(results).not.toHaveProperty('searchUnavailable')
    expect(results.totalItems).toBe(0)
    expect(consoleError).not.toHaveBeenCalled()
  })

  it('sends the user text to query_string with its syntax escaped', async () => {
    const search = noHits()

    await searchElastic(clientWith(search), { q: 'veiðar -lax (title:x' })

    expect(userQueryOf(search)).toBe('veiðar -lax \\(title\\:x')
  })

  it('sends a long pasted title whole', async () => {
    const search = noHits()
    const title =
      'reglugerð um (3.) breytingu á reglugerð nr. 1234/2020 um ' +
      Array.from({ length: 60 }, (_, i) => `orð${i}`).join(' ')

    await searchElastic(clientWith(search), { q: title })

    expect(title.length).toBeGreaterThan(400)
    expect(userQueryOf(search)).toBe(
      'reglugerð um \\(3.\\) breytingu á reglugerð nr. "1234-2020" um ' +
        Array.from({ length: 60 }, (_, i) => `orð${i}`).join(' '),
    )
  })

  it(`sends at most ${MAX_QUERY_TOKENS} tokens, however the words split`, async () => {
    const search = noHits()

    // One "word" that the tokenizer splits into a thousand tokens.
    await searchElastic(clientWith(search), {
      q: Array.from({ length: 1000 }, () => 'a').join('-'),
    })

    expect(userQueryOf(search).match(/a/g)).toHaveLength(MAX_QUERY_TOKENS)
  })

  it('cuts the last reachable page short and keeps the totals past it', async () => {
    const perPage = 30
    const lastPage = Math.ceil(MAX_RESULT_WINDOW / perPage)
    const search = jest.fn().mockResolvedValue({
      body: { hits: { hits: [], total: { value: MAX_RESULT_WINDOW } } },
    })

    await searchElastic(clientWith(search), {
      q: 'veiðar',
      page: String(lastPage),
    })
    const { from, size } = search.mock.calls[0][0]
    expect(from + size).toBe(MAX_RESULT_WINDOW)

    const beyond = await searchElastic(clientWith(search), {
      q: 'veiðar',
      page: String(lastPage + 1),
    })
    expect(search.mock.calls[1][0]).toMatchObject({ from: 0, size: 0 })
    expect(beyond).toMatchObject({
      page: lastPage + 1,
      totalItems: MAX_RESULT_WINDOW,
      totalPages: lastPage,
      data: [],
    })
    expect(beyond).not.toHaveProperty('searchUnavailable')
  })

  it('keeps the regulation-name lookup for a number/year word', async () => {
    const search = noHits()

    await searchElastic(clientWith(search), { q: '123/2020' })

    const body = JSON.stringify(search.mock.calls[0][0].body)
    expect(body).toContain('"query":"\\"123-2020\\""')
    expect(body).toContain('"query":"\\"0123/2020\\""')
  })

  it('leaves a regulation name in a phrase with a space before its closing quote', async () => {
    const search = noHits()

    await searchElastic(clientWith(search), { q: '"breyting 12/2020 "' })

    expect(userQueryOf(search)).toBe('"breyting 12-2020 "')
  })

  it('leaves a regulation name inside a user phrase in that phrase', async () => {
    const search = noHits()

    await searchElastic(clientWith(search), { q: '"breyting 12/2020 á" lax' })

    expect(userQueryOf(search)).toBe('"breyting 12-2020 á" lax')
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

  it('keeps the stack of an error that is not from the index', () => {
    const err = new Error('relation does not exist')

    expect(describeSearchError(err)).toEqual({
      name: 'Error',
      message: 'relation does not exist',
      stack: err.stack,
    })
  })

  it('describes a non-Error throw', () => {
    expect(describeSearchError('boom')).toEqual({ message: 'boom' })
  })
})

describe('escapeUserWords', () => {
  const escape = (q: string) => escapeUserWords(q.split(' ')).join(' ')

  it.each([
    ['veiðar', 'veiðar'],
    ['veið*', 'veið*'],
    ['* lax', '* lax'],
    ['**', '*'],
    ['+veiðar -lax', '+veiðar -lax'],
    ['"veiðar á laxi"', '"veiðar á laxi"'],
    ['-"veiðar á" lax', '-"veiðar á" lax'],
    ['covid-19', 'covid\\-19'],
  ])('keeps the supported syntax: %s', (q, expected) => {
    expect(escape(q)).toBe(expected)
  })

  it.each([
    ['(lax', '\\(lax'],
    ['a) {a} lax^2', 'a\\) \\{a\\} lax\\^2'],
    ['a=b a<b a>b', 'a\\=b a\\<b a\\>b'],
    ['title:lax', 'title\\:lax'],
    ['*veið', '\\*veið'],
    ['ve*ðar ve?ðar', 've\\*ðar ve\\?ðar'],
    ['lax~2', 'lax\\~2'],
    ['/re.*/', '\\/re.\\*\\/'],
    ['[1 to 5]', '\\[1 to 5\\]'],
    ['a&&b a||b !a', 'a\\&\\&b a\\|\\|b \\!a'],
    ['- + "', '\\- \\+ \\"'],
    ['-* "*"', '\\-\\* \\"\\*\\"'],
    ['lax\\', 'lax\\\\'],
  ])('escapes everything else: %s', (q, expected) => {
    expect(escape(q)).toBe(expected)
  })

  it('keeps a phrase with a space just inside its quotes', () => {
    expect(escape('"veiðar á laxi "')).toBe('"veiðar á laxi "')
    expect(escape('" veiðar á laxi"')).toBe('" veiðar á laxi"')
  })

  it('keeps a signed phrase with a space after its opening quote', () => {
    expect(escape('lax -" veiðar á laxi"')).toBe('lax -" veiðar á laxi"')
    expect(escape('lax +" veiðar á laxi"')).toBe('lax +" veiðar á laxi"')
    expect(escape('lax -" veiðar')).toBe('lax -\\" veiðar')
  })

  it('escapes every quote when they do not pair up', () => {
    expect(escape('"veiðar á laxi')).toBe('\\"veiðar á laxi')
    expect(escape('"a b"c" d"')).toBe('\\"a b\\"c\\" d\\"')
  })

  it('does not count an escaped backslash as escaping a quote', () => {
    expect(escape('"lax\\"')).toBe('"lax\\\\"')
  })

  it('handles a long run of * in linear time', () => {
    const word = '*'.repeat(100_000) + 'x'
    const started = Date.now()

    const [escaped] = escapeUserWords([word])

    expect(Date.now() - started).toBeLessThan(500)
    expect(escaped).toBe('\\*'.repeat(100_000) + 'x')
  })
})

describe('truncateToTokens', () => {
  it('counts runs of letters and digits, split by anything else', () => {
    expect(truncateToTokens('veiðar á laxi', 2)).toBe('veiðar á ')
    expect(truncateToTokens('covid-19, 2020/12', 3)).toBe('covid-19, 2020/')
  })

  it('counts every Han and Hiragana character on its own', () => {
    expect(truncateToTokens('法律の規則', 3)).toBe('法律の')
  })

  it('keeps text within the cap untouched', () => {
    expect(truncateToTokens('veiðar á laxi', 3)).toBe('veiðar á laxi')
  })

  it('counts each emoji as a token and never cuts one in two', () => {
    // The emoji is two UTF-16 units and a token of its own, as in the index.
    expect(truncateToTokens('a \u{1F600}b', 2)).toBe('a \u{1F600}')
    expect(truncateToTokens('\u{1F600} \u{1F600} \u{1F600}', 2)).toBe(
      '\u{1F600} \u{1F600} ',
    )
  })
})
