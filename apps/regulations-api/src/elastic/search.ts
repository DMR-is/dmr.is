import esb from 'elastic-builder'
import xss from 'xss'

import { ensureReasonableYear } from '@dmr.is/regulations-tools/utils'

import { PER_PAGE } from '../db/Regulations'
import {
  ISODate,
  Ministry,
  PlainText,
  RegName,
  RegulationListItem,
  RegulationSearchResults,
} from '../routes/types'

import range from '@hugsmidjan/qj/range'
import zeroPad from '@hugsmidjan/qj/zeroPad'
import { Client, errors } from '@opensearch-project/opensearch'
// import { RegulationsIndexBody } from './populate';

export type SearchQueryParams = {
  q?: string // query
  year?: string // regulationYear
  yearTo?: string // regulationYear arnge to
  rn?: string // ministry slug
  ch?: string // lawchapter slug
  iA?: string // 'true' to include amending regulations
  iR?: string // 'true' to include repelled regulations
  page?: string // pagination page
}

/**
 * The parts of a failed search worth logging. A `ResponseError` carries the
 * whole request and response in `meta`, which is large and buries the reason;
 * keep the status and the error type/reason the index reported.
 *
 * `message` carries the actual cause: the client builds it from each
 * `root_cause` entry, while the top-level `reason` of a
 * `search_phase_execution_exception` is only "all shards failed".
 */
export const describeSearchError = (err: unknown) => {
  if (err instanceof errors.ResponseError) {
    const body = err.meta?.body as
      | { error?: { type?: string; reason?: string } | string }
      | undefined
    const error = body?.error
    return {
      name: err.name,
      statusCode: err.statusCode,
      type: typeof error === 'object' ? error?.type : undefined,
      reason: typeof error === 'object' ? error?.reason : error,
      message: err.message,
    }
  }
  if (err instanceof Error) {
    // Not only index errors land here: the index rebuild also catches
    // database and conversion errors, where the stack is the useful part.
    return { name: err.name, message: err.message, stack: err.stack }
  }
  return { message: String(err) }
}

const cleanQuery = (q: string | undefined) =>
  q && xss(q).replace(/\s+/g, ' ').trim().toLowerCase()

/**
 * Tokens of the user's text sent to the index. Every token the analyzers
 * produce becomes a clause per searched field (four), and the index rejects a
 * query past its 1024-clause limit. 150 tokens are ~600 clauses, which leaves
 * room for synonyms and the name and filter clauses, and are far more than
 * any real search: a pasted regulation title is searched whole.
 */
export const MAX_QUERY_TOKENS = 150

/** Characters of `q` a failed search logs. */
export const LOGGED_QUERY_LENGTH = 200

/** A character that is part of a token (a run of letters and digits). */
const TOKEN_CHAR_RE = /[\p{L}\p{N}\p{M}_]/u
/**
 * A character the tokenizer makes a token of on its own: Han, Hiragana, and
 * emoji (counted per code point, so a joined emoji counts more, never less).
 */
const SINGLE_CHAR_TOKEN_RE =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Extended_Pictographic}\p{Regional_Indicator}]/u

/**
 * The start of `text` holding at most `max` tokens, counted roughly the way
 * the index's tokenizer splits text. It errs high for the text this search
 * sees (Icelandic, numbers, CJK, emoji); it does not model every Unicode
 * word-boundary rule, and the 1024-clause limit leaves room for that. Steps
 * by code point, so a character is never cut in two.
 */
export const truncateToTokens = (text: string, max: number) => {
  let tokens = 0
  let inToken = false
  let end = 0
  for (const char of text) {
    if (SINGLE_CHAR_TOKEN_RE.test(char)) {
      tokens++
      inToken = false
    } else if (TOKEN_CHAR_RE.test(char)) {
      if (!inToken) tokens++
      inToken = true
    } else {
      inToken = false
    }
    if (tokens > max) break
    end += char.length
  }
  return text.slice(0, end)
}

/** The first `max` characters, never splitting one (an emoji is two units). */
const truncate = (text: string, max: number) =>
  Array.from(text).slice(0, max).join('')

/** The index serves no hit past this offset (its default `max_result_window`). */
export const MAX_RESULT_WINDOW = 10000

/** Everything `query_string` treats as syntax, escaped unless allowed below. */
const QUERY_SYNTAX_RE = /[\\+\-=&|><!(){}[\]^"~*?:/]/g

const escapeSyntax = (text: string) => text.replace(QUERY_SYNTAX_RE, '\\$&')

const escapeWord = (word: string, allowQuotes: boolean) => {
  const [, sign = '', rest = ''] = word.match(/^([+-]?)(.*)$/) as string[]
  const [, open = '', inner = '', close = ''] = allowQuotes
    ? (rest.match(/^("?)(.*?)("?)$/) as string[])
    : ['', '', rest, '']
  // A plain scan: a lazy `(.*?)(\**)$` regex is quadratic on a run of `*`.
  let bodyEnd = inner.length
  while (bodyEnd > 0 && inner[bodyEnd - 1] === '*') bodyEnd--
  const body = inner.slice(0, bodyEnd)
  const star = bodyEnd < inner.length ? '*' : ''

  if (!body) {
    // A bare `*` matches everything, as it always has.
    if (/^\*+$/.test(word)) return '*'
    // A quote standing alone, signed or not, opens or closes a phrase with a
    // space inside it (`"veiðar á laxi "`, `-" veiðar"`); escapeUserWords
    // escapes it if it does not pair up.
    if (allowQuotes && /^[+-]?"$/.test(word)) return word
    // Any other word of nothing but syntax (`-`, `+`, `""`): plain text.
    return escapeSyntax(word)
  }
  return sign + open + escapeSyntax(body) + star + close
}

const countUnescapedQuotes = (text: string) => {
  let count = 0
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '\\') {
      i++ // the next character is escaped
    } else if (text[i] === '"') {
      count++
    }
  }
  return count
}

/**
 * Makes the user's words safe for `query_string` while keeping the syntax the
 * search page has always offered: `"phrases"`, a trailing `prefix*`, and a
 * leading `+` (required) or `-` (excluded) on a word. Everything else that
 * `query_string` would parse — parentheses, `field:value`, leading wildcards,
 * fuzzy, ranges, regexes — is escaped and searched as text, so no input can
 * make the index reject the query's syntax (its size is MAX_QUERY_TOKENS').
 *
 * Quotes are kept only at the edges of words and only when they pair up;
 * otherwise every quote is escaped.
 */
export const escapeUserWords = (words: ReadonlyArray<string>) => {
  const withQuotes = words.map((word) => escapeWord(word, true))
  return countUnescapedQuotes(withQuotes.join(' ')) % 2 === 0
    ? withQuotes
    : words.map((word) => escapeWord(word, false))
}

/** What a failed search logs about its request: no unknown keys, `q` capped. */
const describeSearchQuery = (query: SearchQueryParams) => ({
  q: truncate(cleanQuery(query.q) || '', LOGGED_QUERY_LENGTH) || undefined,
  year: query.year,
  yearTo: query.yearTo,
  rn: query.rn,
  ch: query.ch,
  iA: query.iA,
  iR: query.iR,
  page: query.page,
})

export async function searchElastic(client: Client, query: SearchQueryParams) {
  let searchQuery = cleanQuery(query.q)

  const nameSearch: Array<esb.Query> = []

  // add filters
  const filters: Array<esb.Query> = []

  const iAQuery = query.iA === 'true'
  const iRQuery = query.iR === 'true'
  const yearFrom = ensureReasonableYear(query.year)

  if (!iAQuery) {
    filters.push(esb.termQuery('type', 'base'))
  }
  if (!iRQuery) {
    filters.push(esb.termQuery('repealed', false))
  }
  if (yearFrom) {
    const yearTo = Math.max(yearFrom, ensureReasonableYear(query.yearTo) || 0)
    const years = range(yearFrom, yearTo)
    filters.push(esb.termsQuery('year', years))
  }
  if (query.rn) {
    filters.push(esb.termQuery('ministrySlug', xss(query.rn)))
  }
  if (query.ch) {
    filters.push(esb.termQuery('lawChaptersSlugs', xss(query.ch)))
  }

  const activeFilters = Boolean(
    iAQuery || iRQuery || yearFrom || query.rn || query.ch,
  )

  // build text search
  const textSearch: Array<esb.Query> = []

  if (searchQuery) {
    const names: Array<string> = []
    const nameRe = /^(\d{1,4})\s*[-/]\s*((?:19|20)\d{2})$/
    const words = truncateToTokens(searchQuery, MAX_QUERY_TOKENS)
      .trim()
      .split(/\s+/)
    // A regulation name is searched as a phrase of our own; the rest is user
    // syntax.
    const nameWords = words.map((word) => {
      const m = word.match(nameRe)
      if (m) {
        const [_, number, year] = m as [string, string, string]
        const numberPadded = zeroPad(parseInt(number), 4)
        names.push(numberPadded + '/' + year)
        return `${number}-${year}`
      } else if (/^\d{1,4}[*]?$/.test(word)) {
        const numberPadded = zeroPad(parseInt(word), 4)
        names.push(numberPadded + '*')
      }
      return undefined
    })
    const escaped = escapeUserWords(
      words.filter((_, i) => nameWords[i] === undefined),
    )
    // Inside a user's phrase the name is already quoted, and quotes of its own
    // would split the phrase in two.
    let quotes = 0
    searchQuery = nameWords
      .map((nameWord) => {
        if (nameWord === undefined) {
          const word = escaped.shift() as string
          quotes += countUnescapedQuotes(word)
          return word
        }
        return quotes % 2 ? nameWord : `"${nameWord}"`
      })
      .join(' ')

    names.forEach((name) => {
      nameSearch.push(
        name.includes('*')
          ? esb.queryStringQuery(name).fields(['name^50'])
          : esb.queryStringQuery(`"${name}"`).fields(['name^100']),
      )
    })

    textSearch.push(
      esb.queryStringQuery(searchQuery).fields([
        'title^23',
        'title.stemmed^20',
        // 'title.compound^10',
        'text^7',
        'text.stemmed^5',
        // 'text.compound^1',
      ]),
    )
  } else if (activeFilters) {
    textSearch.push(
      esb.queryStringQuery('*').analyzeWildcard(true).fields(['title']),
    )
  }

  const searchSections: Array<esb.Query> = [
    // String searches must be filtered for repealed state, regulation type, ministry, etc., etc.
    esb.boolQuery().must(textSearch).filter(filters),
  ]
  if (nameSearch.length) {
    // Name searches, however, should ignore all filters.
    // Just return the the named regulations regardless of their state.
    searchSections.push(
      esb.boolQuery().should(nameSearch).minimumShouldMatch(1),
    )
  }

  // build search body
  const requestBody = esb
    .requestBodySearch()
    .query(esb.boolQuery().should(searchSections).minimumShouldMatch(1))
    .sorts([esb.sort('_score', 'desc'), esb.sort('publishedDate', 'desc')])

  // esb.prettyPrint(requestBody);

  let totalItems = 0
  const pagingPage = Math.max(parseInt('' + query.page) || 1, 1)
  let searchHits: Array<RegulationListItem> = []
  let searchUnavailable = false

  // The index refuses a page that reaches past MAX_RESULT_WINDOW, so the last
  // reachable page is cut short. A page beyond it asks for no hits at all,
  // which still answers with the query's totals.
  const pageFrom = (pagingPage - 1) * PER_PAGE
  const pageSize = Math.min(PER_PAGE, MAX_RESULT_WINDOW - pageFrom)
  const [from, size] = pageSize > 0 ? [pageFrom, pageSize] : [0, 0]

  if (activeFilters || textSearch.length) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let elasticResponse: Record<string, any> = {}

    try {
      elasticResponse = await client.search({
        index: 'regulations',
        size,
        body: requestBody.toJSON(),
        from,
      })
    } catch (err) {
      // A failed search must not break the search page, so it answers as an
      // empty result — flagged, so clients can tell it from a real "no hits".
      // The request is kept inside the index's limits (escapeUserWords,
      // MAX_QUERY_TOKENS, MAX_RESULT_WINDOW), so a failure here is the
      // index's or ours, not the user's.
      searchUnavailable = true
      // eslint-disable-next-line no-console
      console.error('Regulation search failed', describeSearchError(err), {
        query: describeSearchQuery(query),
      })
    }

    type MockElasticHits = {
      hits?: Array<{
        _source: {
          name: RegName
          title: PlainText
          publishedDate: ISODate
          ministry: Ministry
        }
      }>
      total?: { value?: number }
    }

    const hits =
      (elasticResponse.body as unknown as { hits: MockElasticHits } | undefined)
        ?.hits || {}

    searchHits =
      hits.hits?.map((hit) => {
        return {
          name: hit._source.name,
          title: hit._source.title,
          publishedDate: hit._source.publishedDate,
          ministry: hit._source.ministry,
        }
      }) || []

    totalItems = hits.total?.value ?? 0
  }

  const results: RegulationSearchResults = {
    page: pagingPage,
    perPage: PER_PAGE,
    totalPages: Math.ceil(totalItems / PER_PAGE),
    totalItems,
    data: searchHits,
    ...(searchUnavailable && { searchUnavailable: true }),
  }

  return results
}
