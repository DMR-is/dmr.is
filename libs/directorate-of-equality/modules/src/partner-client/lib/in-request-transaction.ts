import { getNamespace } from 'cls-hooked'
import { Transaction } from 'sequelize'
import { Sequelize } from 'sequelize-typescript'

import { CLS_NAMESPACE } from '@dmr.is/constants'

/**
 * Runs `work` in a savepoint on the request's transaction (the one
 * `CLSMiddleware` opens), so its writes commit or roll back with the request
 * and it uses the request's connection rather than a second one from the pool.
 * `sequelize.transaction(cb)` alone does not nest: Sequelize takes a parent
 * only from `{ transaction }`.
 *
 * Outside a request (unit tests, scripts) there is no ambient transaction and
 * `work` gets a top-level transaction of its own.
 */
export const inRequestTransaction = <T>(
  sequelize: Sequelize,
  work: (transaction: Transaction) => Promise<T>,
): Promise<T> => {
  const parent = getNamespace(CLS_NAMESPACE)?.get('transaction') as
    | Transaction
    | undefined

  return sequelize.transaction({ transaction: parent }, work)
}

/**
 * The top-level transaction a savepoint belongs to. A savepoint's own
 * `afterCommit` hooks fire when the savepoint is released, before anything is
 * committed; hooks meant for the real commit go on this one.
 */
export const rootTransaction = (transaction: Transaction): Transaction => {
  let root = transaction as Transaction & { parent?: Transaction }
  while (root.parent) {
    root = root.parent as Transaction & { parent?: Transaction }
  }
  return root
}
