import { getNamespace } from 'cls-hooked'
import type { Transaction, TransactionOptions } from 'sequelize'
import { Sequelize } from 'sequelize-typescript'
import { setTimeout as sleep } from 'timers/promises'

import { CLS_NAMESPACE } from '@dmr.is/constants'

/**
 * A request's transaction, from BEGIN until nothing can use it any more.
 *
 * Once it ends, no statement of it or of its savepoints reaches a database
 * session. Sequelize alone does not ensure that: a savepoint keeps its own
 * `finished` flag and its own reference to the connection. Work that names no
 * transaction (`transaction: null`) or opens its own is not affected.
 */

/**
 * How long ROLLBACK may take before its connection is discarded, which frees
 * the pool slot well inside the 30 seconds that a request waits for a
 * connection. A ROLLBACK this slow is queued behind a statement waiting for
 * another transaction's lock. Its session keeps its own locks until it gets
 * that lock, and then ends, because its client has gone.
 */
const ROLLBACK_TIMEOUT_MS = 3_000

/** Marks the BEGIN, COMMIT and ROLLBACK of a request's own transaction. */
const REQUEST_ROOT = Symbol('requestRootTransaction')

/** What Sequelize keeps on a transaction but leaves out of its types. */
type TransactionInternals = Transaction & {
  parent?: TransactionInternals
  savepoints: Array<TransactionInternals>
  finished?: 'commit' | 'rollback'
  connection: unknown
}

const guarded = new WeakSet<Sequelize>()
const ended = new WeakSet<Transaction>()

const belongsToEndedRequest = (transaction?: Transaction | null): boolean => {
  let root = transaction as TransactionInternals | null | undefined
  while (root?.parent) {
    root = root.parent
  }
  return !!root && ended.has(root)
}

/**
 * Refuses every statement of an ended request at the moment it would be sent.
 * Checking in the hook itself is too early: other `beforeQuery` hooks may
 * still be awaited, and the request can end meanwhile.
 */
const guard = (sequelize: Sequelize) => {
  if (guarded.has(sequelize)) {
    return
  }
  guarded.add(sequelize)

  sequelize.addHook('beforeQuery', (options, query) => {
    const {
      transaction,
      completesTransaction,
      [REQUEST_ROOT]: isRoot,
    } = options as typeof options & {
      completesTransaction?: boolean
      [REQUEST_ROOT]?: boolean
    }

    if (!transaction || (isRoot && completesTransaction)) {
      return
    }

    const target = query as unknown as {
      run: (...args: Array<unknown>) => Promise<unknown>
    }
    const run = target.run.bind(target)

    target.run = async (...args) => {
      if (belongsToEndedRequest(transaction)) {
        throw new Error('The request this query belongs to has already ended')
      }
      return run(...args)
    }
  })
}

export const beginRequestTransaction = (
  sequelize: Sequelize,
): Promise<Transaction> => {
  guard(sequelize)

  return sequelize.transaction({ [REQUEST_ROOT]: true } as TransactionOptions)
}

/**
 * Runs `work` with no ambient transaction, so its queries stand on their own.
 * For work that belongs to what a request committed, not to the request.
 */
export const outsideRequestTransaction = <T>(work: () => T): T => {
  const namespace = getNamespace(CLS_NAMESPACE)

  if (!namespace) {
    return work()
  }

  return namespace.runAndReturn(() => {
    namespace.set('transaction', null)
    return work()
  })
}

/** Finished savepoints can neither commit, run their hooks nor clean up. */
const finishSavepoints = (
  transaction: TransactionInternals,
  action: 'commit' | 'rollback',
) => {
  for (const savepoint of transaction.savepoints) {
    savepoint.finished ??= action
    finishSavepoints(savepoint, action)
  }
}

/**
 * Commits or rolls back a request's transaction. From this call on, nothing
 * else that uses it reaches the database. Statements already sent are ahead
 * of COMMIT or ROLLBACK on the connection and end inside the transaction.
 *
 * A ROLLBACK that cannot finish in time, because it is queued behind a
 * statement waiting for a lock, costs the request its session.
 */
export const endRequestTransaction = async (
  sequelize: Sequelize,
  transaction: Transaction,
  action: 'commit' | 'rollback',
): Promise<void> => {
  const root = transaction as TransactionInternals
  const { connection } = root

  ended.add(root)
  finishSavepoints(root, action)

  // Sequelize clears the ambient transaction when it releases the connection.
  // Outside the request's context that leaves late work of the request with
  // its ended transaction, and refused, instead of with none, and autocommitted.
  const completed = outsideRequestTransaction(() => root[action]())

  if (action === 'commit') {
    return completed
  }

  const timeout = new AbortController()
  const timedOut = await Promise.race([
    completed.then(() => false),
    sleep(ROLLBACK_TIMEOUT_MS, true, { signal: timeout.signal }),
  ]).finally(() => timeout.abort())

  if (!timedOut) {
    return
  }

  // Never back to the pool: the session may still be running the statement.
  const { connectionManager } = sequelize as unknown as {
    connectionManager: {
      destroyConnection: (connection: unknown) => Promise<void>
    }
  }
  connectionManager.destroyConnection(connection).catch(() => undefined)

  throw new Error('Rollback timed out, so its connection was discarded')
}
