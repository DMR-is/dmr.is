/* eslint-disable no-console */
import { FastifyPluginCallback } from 'fastify'

import {
  IntPositive,
  RegName,
  RegulationOptionList,
} from '@dmr.is/regulations-tools/types'
import { ensurePosInt, ensureRegName } from '@dmr.is/regulations-tools/utils'

import {
  getAllRegulations,
  getNewestRegulations,
  getRegulationsCount,
  getRegulationsOptionsList,
  PER_PAGE,
  RegulationListItemFull,
} from '../db/Regulations'
import { get, set } from '../utils/cache'
import { cacheControl, QStr } from '../utils/misc'
import { sendStoredList } from '../utils/storedList'

const NEWEST_TTL = 0.5
const NEWEST_REDIS_TTL = NEWEST_TTL * 60 * 60
/** The last page that is read while the total is not known. Well above the real
 * number of pages. */
const NEWEST_MAX_PAGE = 2000

const OPTIONSLIST_TTL = 24
/** Well above the longest list in use. */
const OPTIONSLIST_MAX_NAMES = 500

export const regulationsRoutes: FastifyPluginCallback = (
  fastify,
  opts,
  done,
) => {
  /**
   * Gets latest regulations as paged array
   * @returns {Array<DB_Regulation>}
   */
  fastify.get<QStr<'page'>>('/regulations/newest', opts, async (req, res) => {
    const { redis } = fastify

    const page = ensurePosInt(req.query.page || '') || (1 as IntPositive)

    let totalItems: number
    let lastPage: number

    const cacheKeyTotalItems = `regulations-total-items`
    const cachedTotalItems = await get<number | null>(redis, cacheKeyTotalItems)

    if (cachedTotalItems) {
      totalItems = cachedTotalItems
      lastPage = Math.ceil(totalItems / PER_PAGE)
    } else {
      try {
        totalItems = await getRegulationsCount()
        lastPage = Math.ceil(totalItems / PER_PAGE)
        set(redis, cacheKeyTotalItems, totalItems, NEWEST_REDIS_TTL)
      } catch (e) {
        console.error('unable to get regulationsCount', e)
        // recoverable, answer with a guess. There are more regulations than
        // this, so it can't decide which pages exist.
        totalItems = 1000
        lastPage = NEWEST_MAX_PAGE
      }
    }

    const totalPages = Math.ceil(totalItems / PER_PAGE)

    let data: Array<RegulationListItemFull> = []

    if (page <= lastPage) {
      const cacheKey = `regulations-newest-page-${page}`
      const cached = await get<Array<RegulationListItemFull> | null>(
        redis,
        cacheKey,
      )

      if (cached) {
        data = cached
      } else {
        try {
          data = await getNewestRegulations({
            skip: (page - 1) * PER_PAGE,
            take: PER_PAGE,
          })
        } catch (e) {
          console.error('unable to get newest regulations', e)
          return res.status(500).send()
        }
        if (data.length > 0) {
          set(redis, cacheKey, data, NEWEST_REDIS_TTL)
        }
      }
    }

    cacheControl(res, NEWEST_TTL)
    return res.send({
      page,
      perPage: PER_PAGE,
      totalPages,
      totalItems,
      data,
    })
  })

  // ---------------------------------------------------------------------------

  // Use-case: Fetch "gildandi stofnreglugerðir" full text
  // for Ísland.is's general-purpose site search index.
  fastify.get('/regulations/all/current/full', opts, (req, res) =>
    sendStoredList(res, {
      path: 'backup-json/all-current-full.json',
      build: () => getAllRegulations({ full: true }),
      publicCache: true,
    }),
  )

  // Use-case Fetch *all* regluations, full text to feed into
  // Reglugerðasafn's special purpose search-engine
  fastify.get<QStr<'template'>>(
    '/regulations/all/extra',
    Object.assign({}, opts, {
      onRequest: fastify.basicAuth,
    }),
    (req, res) =>
      sendStoredList(res, {
        path: 'backup-json/all-extra.json',
        build: () => getAllRegulations({ extra: true, includeRepealed: true }),
      }),
  )

  // Use-case: Fetch all base regulations with minimal data
  // for Ísland.is's regulation admin editor impacts registration
  fastify.get('/regulations/all/current/minimal', opts, (req, res) =>
    sendStoredList(res, {
      path: 'backup-json/all-current-minimal.json',
      build: () => getAllRegulations(),
      publicCache: true,
    }),
  )

  /**
   * Use-case: Fetch RegulationOption[] by list of regName[]
   * for Ísland.is's regulation admin editor impacts registration
   * @param {string} names - Comma separated list of RegNames to filter, at most
   * 500 different names
   * @returns {RegulationOptionList}
   */
  fastify.get<QStr<'names'>>(
    '/regulations/optionsList',
    opts,
    async (req, res) => {
      const names = req.query.names ? req.query.names.split(',') : []

      // Different spellings of a name become the same RegName.
      const regNames = [
        ...new Set(
          names
            .map((maybeName) => ensureRegName(maybeName))
            .filter((name): name is RegName => !!name),
        ),
      ]

      if (!regNames.length) {
        return []
      }
      if (regNames.length > OPTIONSLIST_MAX_NAMES) {
        return res.status(400).send({
          error: `At most ${OPTIONSLIST_MAX_NAMES} names are allowed`,
        })
      }

      let optionsList: RegulationOptionList

      try {
        optionsList = await getRegulationsOptionsList(regNames)
      } catch (e) {
        console.error('unable to get regulations optionsList', names, e)
        return res.status(500).send()
      }

      cacheControl(res, OPTIONSLIST_TTL)
      return res.send(optionsList)
    },
  )

  done()
}
