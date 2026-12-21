import { getNamespace } from 'cls-hooked'
import type { Transaction } from 'sequelize'

import { CLS_NAMESPACE } from '@dmr.is/constants'
import type { Logger } from '@dmr.is/logging'

/** Defers work until the request commits; see `createAfterCommitRunner`. */
export type AfterCommitRunner = (
  label: string,
  work: () => Promise<void>,
) => Promise<void>

/**
 * Defers irrevocable outbound work (mail, island.is callbacks) until the
 * request transaction has committed. `Sequelize.useCLS` plus
 * `CLSMiddleware.forRoutes('*')` puts every query in one ambient transaction
 * that the middleware commits in `res.on('finish')`, after the response, so
 * work sent inline could stand while its writes are rolled back.
 *
 * The transaction is resolved per call. Without one (a unit test, or a caller
 * outside the HTTP pipeline) the caller awaits the work directly and receives
 * any error.
 *
 * Reads inside the work are safe: `Transaction.commit` runs `_clearCls()`
 * before it awaits these hooks, so a query made from the work takes a fresh
 * pooled connection with no ambient transaction instead of joining the
 * finished one.
 *
 * Hooks also run when the COMMIT itself throws: Sequelize awaits them in
 * `commit()`'s `finally`. Being in one is therefore not proof that the writes
 * landed, and this helper cannot check that for its callers. Work must verify
 * the state it acts on first; `ReportWorkflowService.decisionLanded` is the
 * pattern both report decision callbacks use. Rollback skips the hooks
 * entirely.
 *
 * Deferred work must not reject: `CLSMiddleware` calls `commit()` from an
 * un-awaited `finish` handler, so a rejection would escape with no request to
 * attach it to. Deferred failures are logged in the caller's context instead.
 *
 * Nothing durable records the deferred work. If the process exits between
 * commit and hook, the work never happens; use the notice outbox where that
 * matters.
 */
export const createAfterCommitRunner =
  (logger: Logger, context: string): AfterCommitRunner =>
  async (label, work) => {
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
