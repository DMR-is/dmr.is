'use strict'

/**
 * Company-register messages can go to the island.is mailbox.
 *
 * - `COMPANY_MESSAGE` on `mailbox_delivery_kind_enum`: the mailbox delivery
 *   of one admin-authored message to one company. Nothing here may use the
 *   new value: an enum value added in a transaction cannot be used in that
 *   same transaction.
 * - `company_email_recipient.channel`: how each recipient row is delivered.
 *   Every existing row was an email, hence the default.
 */
module.exports = {
  up: (queryInterface) => {
    return queryInterface.sequelize.query(`
      BEGIN;

      ALTER TYPE mailbox_delivery_kind_enum ADD VALUE IF NOT EXISTS 'COMPANY_MESSAGE';

      DO $$
      BEGIN
        CREATE TYPE company_email_channel_enum AS ENUM ('EMAIL', 'MAILBOX');
      EXCEPTION
        WHEN duplicate_object THEN NULL;
      END $$;

      ALTER TABLE company_email_recipient
        ADD COLUMN IF NOT EXISTS channel company_email_channel_enum NOT NULL DEFAULT 'EMAIL';

      COMMIT;
    `)
  },

  // PostgreSQL cannot drop an enum value, so COMPANY_MESSAGE stays; nothing
  // writes it once the code that uses it is rolled back.
  down: (queryInterface) => {
    return queryInterface.sequelize.query(`
      BEGIN;

      ALTER TABLE company_email_recipient DROP COLUMN IF EXISTS channel;
      DROP TYPE IF EXISTS company_email_channel_enum;

      COMMIT;
    `)
  },
}
