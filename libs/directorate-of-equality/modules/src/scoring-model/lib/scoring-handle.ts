import { UniqueConstraintError } from 'sequelize'

import { ConflictException } from '@nestjs/common'

type Identified = { id: string; externalId: string | null }

/**
 * Looks rows up by a handle: our id, or the caller's `externalId`.
 *
 * Our id wins. An `externalId` may be a UUID of the caller's own, so the two can
 * in principle be equal, and the order has to be the same everywhere.
 *
 * Ids are compared in lower case, as Postgres compares a `uuid`.
 */
export const indexByHandle = <T extends Identified>(
  rows: T[],
): ((handle: string) => T | undefined) => {
  const byId = new Map(rows.map((row) => [row.id.toLowerCase(), row]))
  const byExternalId = new Map(
    rows.flatMap((row) =>
      row.externalId ? [[row.externalId, row] as const] : [],
    ),
  )

  return (handle) => byId.get(handle.toLowerCase()) ?? byExternalId.get(handle)
}

/**
 * The unique indexes on `external_id`, added by m-20261229. The one on steps is
 * left out: a scale is replaced whole under a lock, and `setSteps` refuses a
 * repeated value itself.
 */
const EXTERNAL_ID_INDEXES = [
  'scoring_model_external_id_idx',
  'scoring_criterion_external_id_idx',
  'scoring_sub_criterion_external_id_idx',
  'scoring_role_external_id_idx',
]

/**
 * Runs a write and answers `409` when its `externalId` is already in use.
 *
 * The index decides rather than a lookup beforehand, so two simultaneous calls
 * with one `externalId` cannot both succeed. The violation aborts the request's
 * transaction, which the `409` rolls back anyway.
 */
export const withExternalIdConflict = async <T>(
  write: () => Promise<T>,
): Promise<T> => {
  try {
    return await write()
  } catch (error) {
    const constraint =
      error instanceof UniqueConstraintError
        ? (error.parent as { constraint?: string } | undefined)?.constraint
        : undefined

    if (constraint && EXTERNAL_ID_INDEXES.includes(constraint)) {
      throw new ConflictException('externalId er þegar í notkun')
    }

    throw error
  }
}
