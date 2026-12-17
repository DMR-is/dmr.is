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
): Promise<T> =>
  sequelize.transaction({ transaction: requestTransaction() }, work)

/** The transaction `CLSMiddleware` opened for this request, if any. */
export const requestTransaction = (): Transaction | undefined =>
  getNamespace(CLS_NAMESPACE)?.get('transaction') as Transaction | undefined

/**
 * Runs `hook` once the top-level transaction `transaction` belongs to has
 * committed, or at once when there is none (unit tests, scripts).
 *
 * ⚠️ Sequelize runs `afterCommit` hooks even when the COMMIT itself fails, and
 * awaits them before the commit settles. So `hook` must not throw and must not
 * wait on slow work, and anything it does that assumes the write stood must
 * read the row back first.
 */
export const afterRequestCommit = (
  transaction: Transaction | undefined,
  hook: () => void,
): void => {
  if (transaction) {
    rootTransaction(transaction).afterCommit(hook)
  } else {
    hook()
  }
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
