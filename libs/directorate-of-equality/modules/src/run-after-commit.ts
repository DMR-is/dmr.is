import { getNamespace } from 'cls-hooked'
import type { Transaction } from 'sequelize'

import { CLS_NAMESPACE } from '@dmr.is/constants'
import type { Logger } from '@dmr.is/logging'

/**
 * Resolve the request transaction for each call. Without one the caller
 * awaits the work directly and receives any error.
 *
 * Sequelize clears CLS before running hooks in commit's finally block,
 * even if COMMIT fails. Callers must check that their writes landed before
 * performing irreversible work. Rollback skips the hooks entirely.
 *
 * CLSMiddleware commits after the response finishes. A rejected hook would
 * escape that event handler, so log deferred failures in the caller's context.
 */
export const createAfterCommitRunner =
  (logger: Logger, context: string) =>
  async (label: string, work: () => Promise<void>): Promise<void> => {
    const transaction = getNamespace(CLS_NAMESPACE)?.get('transaction') as
      | Transaction
      | undefined

    if (!transaction) {
      await work()
      return
    }

    transaction.afterCommit(async () => {
      try {
        await work()
      } catch (error) {
        logger.error(`Post-commit ${label} failed`, {
          context,
          message: error instanceof Error ? error.message : String(error),
        })
      }
    })
  }
