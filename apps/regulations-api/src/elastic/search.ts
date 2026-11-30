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
    return { name: err.name, message: err.message }
  }
  return { message: String(err) }
}

const cleanQuery = (q: string | undefined) =>
  q && xss(q).replace(/\s+/g, ' ').trim().toLowerCase()

/**
 * Search syntax open to the user's text: `"phrases"`, trailing `prefix*`,
 * `+`/`|`/`-` and parentheses. `simple_query_string` never rejects a query it
 * cannot parse, and leaves out what `query_string` would have allowed:
 * leading wildcards, regexes, fuzzy and proximity terms, and `field:value`.
 */
export const USER_QUERY_FLAGS = 'AND|OR|NOT|PHRASE|PREFIX|PRECEDENCE|WHITESPACE'

/** What a failed search logs about its request: no unknown keys, `q` capped. */
const describeSearchQuery = (query: SearchQueryParams) => ({
  q: cleanQuery(query.q)?.slice(0, 200),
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
    searchQuery = searchQuery
      .split(/\s+/)
      .map((word) => {
        const nameRe = /^(\d{1,4})\s*[-/]\s*((?:19|20)\d{2})$/
        const m = word.match(nameRe)
        if (m) {
          const [_, number, year] = m as [string, string, string]
          const numberPadded = zeroPad(parseInt(number), 4)
          names.push(numberPadded + '/' + year)
          return `"${number}-${year}"`
        } else if (/^\d{1,4}[*]?$/.test(word)) {
          const numberPadded = zeroPad(parseInt(word), 4)
          names.push(numberPadded + '*')
        }
        return word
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
      esb.simpleQueryStringQuery(searchQuery).flags(USER_QUERY_FLAGS).fields([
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

  if (activeFilters || textSearch.length) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let elasticResponse: Record<string, any> = {}

    try {
      elasticResponse = await client.search({
        index: 'regulations',
        size: PER_PAGE,
        body: requestBody.toJSON(),
        from: (pagingPage - 1) * PER_PAGE,
      })
    } catch (err) {
      // A failed search must not break the search page, so it answers as an
      // empty result — flagged, so clients can tell it from a real "no hits".
      // The user's text cannot cause this (see USER_QUERY_FLAGS), so every
      // failure here is the index's or ours.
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
