'use strict'

/**
 * What a company message knows when its sending is cut off.
 *
 * - `EMAIL_UNCONFIRMED` on `company_email_recipient_status_enum`: an email
 *   whose send started and whose outcome was never saved (the process
 *   stopped, or the database refused the write). It may be out, so it is
 *   never sent again; the counterpart of `MAILBOX_UNCONFIRMED`.
 * - `company_email_recipient.send_started_at`: written just before a
 *   recipient's send and cleared when its outcome is recorded. A PENDING
 *   row carrying it was cut off mid-send: no retry takes it over and no
 *   sweep fails it. An email is recorded EMAIL_UNCONFIRMED; a letter as its
 *   delivery record reads.
 * - `company_email.leftovers_swept_at`: when a FAILED batch's leftover
 *   PENDING rows were all settled; null on every other batch. The resume
 *   task sweeps again only a FAILED batch where this is null. FAILED
 *   batches from before this migration are marked swept here, so the sweep
 *   never reaches them: their PENDING rows stay as they were.
 *
 * Partial indexes for the two resume-task reads, both over few rows.
 */
module.exports = {
  async up(queryInterface) {
    // Outside the transaction below: a new enum value is only usable once
    // the ADD VALUE that created it has committed.
    await queryInterface.sequelize.query(
      `ALTER TYPE company_email_recipient_status_enum ADD VALUE IF NOT EXISTS 'EMAIL_UNCONFIRMED';`,
    )

    await queryInterface.sequelize.query(`
      BEGIN;

      ALTER TABLE company_email_recipient
        ADD COLUMN IF NOT EXISTS send_started_at TIMESTAMPTZ;

      ALTER TABLE company_email
        ADD COLUMN IF NOT EXISTS leftovers_swept_at TIMESTAMPTZ;

      COMMENT ON COLUMN company_email_recipient.send_started_at IS 'Set just before this recipient is sent, cleared when its outcome is recorded. On a PENDING row: the send was cut off and may have gone out.';
      COMMENT ON COLUMN company_email.leftovers_swept_at IS 'When this FAILED batch''s leftover PENDING rows were all settled; null on other batches. A FAILED batch with null is swept again by the resume task.';

      UPDATE company_email
        SET leftovers_swept_at = COALESCE(completed_at, now())
        WHERE status = 'FAILED'
          AND leftovers_swept_at IS NULL;

      CREATE INDEX IF NOT EXISTS company_email_recipient_cut_off_idx
        ON company_email_recipient (send_started_at)
        WHERE status = 'PENDING' AND send_started_at IS NOT NULL;

      CREATE INDEX IF NOT EXISTS company_email_unswept_idx
        ON company_email (completed_at)
        WHERE status = 'FAILED' AND leftovers_swept_at IS NULL;

      COMMIT;
    `)
  },

  // PostgreSQL cannot drop an enum value, so EMAIL_UNCONFIRMED stays;
  // nothing writes it once the code that uses it is rolled back. Rows
  // already written with it stay too: counted in no bucket, never retried.
  async down(queryInterface) {
    await queryInterface.sequelize.query(`
      BEGIN;

      DROP INDEX IF EXISTS company_email_unswept_idx;
      DROP INDEX IF EXISTS company_email_recipient_cut_off_idx;

      ALTER TABLE company_email DROP COLUMN IF EXISTS leftovers_swept_at;
      ALTER TABLE company_email_recipient DROP COLUMN IF EXISTS send_started_at;

      COMMIT;
    `)
  },
}
