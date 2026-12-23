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
 *
 * The savepoint ends with the request transaction: once that is committed or
 * rolled back, queries on the savepoint are refused. See `endsWithParent`.
 * When the request transaction has already ended, no savepoint is opened and
 * the call rejects. The check and the savepoint's first statement run with no
 * I/O between them, and the request transaction ends only from a response
 * event, so it cannot end in that gap.
 */
export const inRequestTransaction = async <T>(
  sequelize: Sequelize,
  work: (transaction: Transaction) => Promise<T>,
): Promise<T> => {
  const parent = requestTransaction() as TransactionState | undefined

  if (parent?.finished) {
    throw new Error(
      `The request transaction has already ended (${parent.finished})`,
    )
  }

  return sequelize.transaction({ transaction: parent }, (transaction) =>
    work(endsWithParent(transaction)),
  )
}

type TransactionState = Transaction & {
  finished?: string
  parent?: TransactionState
}

/**
 * Makes a savepoint read as finished once its parent is.
 *
 * Sequelize checks only a query's own transaction for `finished`, and ending
 * a top-level transaction marks only that one and returns its connection to
 * the pool. Taking `finished` from the parent, while the savepoint has no
 * state of its own, makes Sequelize refuse queries on the savepoint once the
 * request transaction has ended. Its rollback is skipped too, and its commit,
 * which sends no SQL for a savepoint, throws instead: the managed
 * `sequelize.transaction` rejects and the savepoint's own `afterCommit` hooks
 * do not run (`afterRequestCommit` registers on the top-level transaction, not
 * here). A top-level transaction is returned unchanged.
 */
export const endsWithParent = (transaction: Transaction): Transaction => {
  const savepoint = transaction as TransactionState
  const parent = savepoint.parent

  if (!parent) {
    return transaction
  }

  let own = savepoint.finished

  Object.defineProperty(savepoint, 'finished', {
    configurable: true,
    enumerable: true,
    get: () => own ?? parent.finished,
    set: (state: string | undefined) => {
      own = state
    },
  })

  return transaction
}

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
