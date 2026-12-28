/* eslint-disable no-console */
import { FastifyPluginCallback } from 'fastify'

import { getLawChapterList, getLawChapterTree } from '../db/LawChapter'
import { get, set } from '../utils/cache'
import { cacheControl, QStr } from '../utils/misc'
import { LawChapter, LawChapterTree } from './types'

import { DAY, SECOND } from '@hugsmidjan/qj/time'

const LAWCHAPTER_TTL = 24
const LAWCHAPTER_REDIS_TTL = 1 * (DAY / SECOND)
const LAWCHAPTER_LIST_KEY = 'lawchapters:all'

export const lawChapterRoutes: FastifyPluginCallback = (
  fastify,
  opts,
  done,
) => {
  /**
   * Gets all LawChapters sorted by slug
   * @param {string} slugs - Comma separated list of LawChapterSlug to filter
   * @returns {Array<LawChapter>}
   */
  fastify.get<QStr<'slugs'>>('/lawchapters', opts, async (req, res) => {
    const { redis } = fastify

    const slugs = req.query.slugs
      ? new Set(req.query.slugs.split(','))
      : undefined

    const cached = await get<Array<LawChapter> | null>(
      redis,
      LAWCHAPTER_LIST_KEY,
    )

    let lawChapters: Array<LawChapter>

    if (cached) {
      lawChapters = cached
    } else {
      try {
        lawChapters = await getLawChapterList()
      } catch (e) {
        console.error('unable to get law chapters', e)
        return res.status(500).send()
      }
      if (lawChapters.length > 0) {
        set(redis, LAWCHAPTER_LIST_KEY, lawChapters, LAWCHAPTER_REDIS_TTL)
      }
    }

    cacheControl(res, LAWCHAPTER_TTL)
    return res.send(lawChapters.filter(({ slug }) => !slugs || slugs.has(slug)))
  })

  /**
   * Gets a tree containing all LawChapters sorted by slug
   * @returns {LawChapterTree}
   */
  fastify.get('/lawchapters/tree', opts, async (req, res) => {
    const { redis } = fastify

    const cacheKey = `lawchapterstree`

    const cached = await get<LawChapterTree | null>(redis, cacheKey)

    let lawChapterTree

    if (cached) {
      lawChapterTree = cached
    } else {
      try {
        lawChapterTree = await getLawChapterTree()
      } catch (e) {
        console.error('unable to get law chapter tree', e)
        return res.status(500).send()
      }
      set(redis, cacheKey, lawChapterTree, LAWCHAPTER_REDIS_TTL)
    }

    cacheControl(res, LAWCHAPTER_TTL)
    return res.send(lawChapterTree)
  })

  done()
}
