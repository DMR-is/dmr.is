import { FastifyPluginCallback } from 'fastify'

import { getAllMinistries } from '../db/Ministry'
import { MinistryAttributes } from '../models'
import { get, set } from '../utils/cache'
import { cacheControl, QStr } from '../utils/misc'
import { MinistryListItem } from './types'

import { DAY, SECOND } from '@hugsmidjan/qj/time'

const MINISTRY_TTL = 1
const MINISTRY_REDIS_TTL = 1 * (DAY / SECOND)
// DELETE /cache/ministries clears the keys that start with `ministries`.
const MINISTRY_LIST_KEY = 'ministries:all'

export const ministryRoutes: FastifyPluginCallback = (fastify, opts, done) => {
  /**
   * Gets all minitries
   * @param {string} slugs - Comma separated list of MinistrySlugs to filter
   * @returns {MinistryList}
   */
  fastify.get<QStr<'slugs'>>('/ministries', opts, async (req, res) => {
    const { redis } = fastify

    const slugs = req.query.slugs
      ? new Set(req.query.slugs.split(','))
      : undefined

    const cached = await get<Array<MinistryAttributes> | null>(
      redis,
      MINISTRY_LIST_KEY,
    )

    let data: Array<MinistryAttributes>

    if (cached) {
      data = cached
    } else {
      try {
        data = await getAllMinistries()
      } catch (e) {
        // eslint-disable-next-line no-console
        console.error('unable to get all ministries', e)
        return res.status(500).send()
      }
      if (data.length > 0) {
        set(redis, MINISTRY_LIST_KEY, data, MINISTRY_REDIS_TTL)
      }
    }
    const ministries = data
      .filter(({ slug }) => !slugs || slugs.has(slug))
      .map((m): MinistryListItem => {
        const { id, ...ministry } = m
        return ministry
      })
    cacheControl(res, MINISTRY_TTL)
    return res.send(ministries)
  })

  done()
}
