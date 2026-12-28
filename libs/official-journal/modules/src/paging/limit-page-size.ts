import { PAGING_MAXIMUM_PAGE_SIZE } from '@dmr.is/constants'

/**
 * The page size a list of adverts or cases uses for the size it was asked for:
 * a whole number from 1 to 100. A size outside that range gets the nearest one
 * instead of an error, because the public lists have callers we do not know.
 *
 * Accepts strings because `GetAdvertsQueryParams` leaves numbers as they arrive
 * in the URL.
 */
export const limitPageSize = (pageSize: number | string): number =>
  Math.min(Math.max(1, Math.trunc(Number(pageSize))), PAGING_MAXIMUM_PAGE_SIZE)
