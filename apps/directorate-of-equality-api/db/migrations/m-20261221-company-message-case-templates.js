'use strict'

/**
 * Company-register messages are filed under their own One case templates, one
 * case per message.
 *
 * - `COMPANY_MESSAGE_SALARY` and `COMPANY_MESSAGE_EQUALITY` on
 *   `mailbox_delivery_kind_enum`: a message about salary reporting files under
 *   EFTIRLIT-SKYRSLA, one about the equality plan under EFTIRLIT-J-AAETLUN
 *   (created by Jafnréttisstofa 17 Dec 2026). The old `COMPANY_MESSAGE` stays
 *   for rows written before this, so a resumed batch keeps its delivery key.
 *   Nothing here may use the new values: an enum value added in a transaction
 *   cannot be used in that same transaction.
 * - `company_email.report_type`: which of the two a message is about, chosen
 *   by the admin. Null on every batch from before this.
 * - `mailbox_delivery.one_case_closed_at`: when we closed the delivery's case
 *   in One (CloseCase), so the next CreateCase for the company opens a new
 *   one. Only company messages close their case.
 */
module.exports = {
  up: (queryInterface) => {
    return queryInterface.sequelize.query(`
      BEGIN;

      ALTER TYPE mailbox_delivery_kind_enum ADD VALUE IF NOT EXISTS 'COMPANY_MESSAGE_SALARY';
      ALTER TYPE mailbox_delivery_kind_enum ADD VALUE IF NOT EXISTS 'COMPANY_MESSAGE_EQUALITY';

      ALTER TABLE company_email
        ADD COLUMN IF NOT EXISTS report_type report_type_enum;

      ALTER TABLE mailbox_delivery
        ADD COLUMN IF NOT EXISTS one_case_closed_at TIMESTAMPTZ;

      COMMIT;
    `)
  },

  // PostgreSQL cannot drop an enum value, so the two kinds stay; nothing
  // writes them once the code that uses them is rolled back.
  down: (queryInterface) => {
    return queryInterface.sequelize.query(`
      BEGIN;

      ALTER TABLE mailbox_delivery DROP COLUMN IF EXISTS one_case_closed_at;
      ALTER TABLE company_email DROP COLUMN IF EXISTS report_type;

      COMMIT;
    `)
  },
}
