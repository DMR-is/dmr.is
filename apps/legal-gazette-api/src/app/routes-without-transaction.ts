import { RequestMethod } from '@nestjs/common'
import { type RouteInfo } from '@nestjs/common/interfaces'

/**
 * Routes that `CLSMiddleware` skips, so they hold no database connection while
 * they wait. Their queries run on their own, outside a request transaction.
 */
export const ROUTES_WITHOUT_TRANSACTION: RouteInfo[] = [
  { path: 'adverts/pdf/:id', method: RequestMethod.GET, version: '1' },
]
