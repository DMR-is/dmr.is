'use strict'

/**
 * Company-register messages can go to the island.is mailbox.
 *
 * - `COMPANY_MESSAGE` on `mailbox_delivery_kind_enum`: the mailbox delivery
 *   of one admin-authored message to one company. Nothing here may use the
 *   new value: an enum value added in a transaction cannot be used in that
 *   same transaction.
 * - `MAILBOX_UNCONFIRMED` on `company_email_recipient_status_enum`: a mailbox
 *   letter One may hold or have sent but did not confirm.
 * - `CUSTOM_EMAIL_UNCONFIRMED` on `company_event_type_enum`: the timeline
 *   entry for such a letter. Not `CUSTOM_EMAIL_FAILED`, which would read as
 *   not delivered and invite a resend that duplicates it; the same split as
 *   the reminders' `_UNCONFIRMED` events.
 * - `company_email_recipient.channel`: how each recipient row is delivered.
 *   Every existing row was an email, hence the default.
 * - `company_email.heartbeat_at`: bumped while a batch is being sent, so the
 *   resume task can tell a batch whose process died (a deploy mid-recall) from
 *   one still running, and finish it under the same delivery keys instead of
 *   leaving its rows PENDING for good.
 */
module.exports = {
  up: (queryInterface) => {
    return queryInterface.sequelize.query(`
      BEGIN;

      ALTER TYPE mailbox_delivery_kind_enum ADD VALUE IF NOT EXISTS 'COMPANY_MESSAGE';
      ALTER TYPE company_email_recipient_status_enum ADD VALUE IF NOT EXISTS 'MAILBOX_UNCONFIRMED';
      ALTER TYPE company_event_type_enum ADD VALUE IF NOT EXISTS 'CUSTOM_EMAIL_UNCONFIRMED';

      DO $$
      BEGIN
        CREATE TYPE company_email_channel_enum AS ENUM ('EMAIL', 'MAILBOX');
      EXCEPTION
        WHEN duplicate_object THEN NULL;
      END $$;

      ALTER TABLE company_email_recipient
        ADD COLUMN IF NOT EXISTS channel company_email_channel_enum NOT NULL DEFAULT 'EMAIL';

      ALTER TABLE company_email
        ADD COLUMN IF NOT EXISTS heartbeat_at TIMESTAMPTZ;

      COMMIT;
    `)
  },

  // PostgreSQL cannot drop an enum value, so COMPANY_MESSAGE,
  // MAILBOX_UNCONFIRMED and CUSTOM_EMAIL_UNCONFIRMED stay; nothing writes them once the code that uses
  // them is rolled back.
  down: (queryInterface) => {
    return queryInterface.sequelize.query(`
      BEGIN;

      ALTER TABLE company_email DROP COLUMN IF EXISTS heartbeat_at;
      ALTER TABLE company_email_recipient DROP COLUMN IF EXISTS channel;
      DROP TYPE IF EXISTS company_email_channel_enum;

      COMMIT;
    `)
  },
}
