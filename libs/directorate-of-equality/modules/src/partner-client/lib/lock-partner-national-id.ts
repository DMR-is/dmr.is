import { QueryTypes, Transaction } from 'sequelize'
import { Sequelize } from 'sequelize-typescript'

/**
 * Serialises every write that decides whether a kennitala is, or is becoming, a
 * partner client: submitting an application, approving one, and an admin
 * creating a firm directly.
 *
 * Each of those reads "is there a live firm?" and "is there a pending
 * application?" before writing. The partial unique indexes guard each table
 * alone, but nothing guards the pair: an approval committing between a
 * submission's two reads would leave a pending application beside a live firm.
 * Taking this lock first makes the reads and the write one step per kennitala.
 *
 * Transaction-scoped: released at commit or rollback, never held across
 * requests. Re-entrant within one transaction, so approval may take it and then
 * call `PartnerClientService.create`, which takes it again.
 */
export const lockPartnerNationalId = async (
  sequelize: Sequelize,
  nationalId: string,
  transaction: Transaction,
): Promise<void> => {
  await sequelize.query('SELECT pg_advisory_xact_lock(hashtext(:key))', {
    replacements: { key: `doe_partner_client:${nationalId}` },
    type: QueryTypes.SELECT,
    transaction,
  })
}
