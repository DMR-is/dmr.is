'use strict'

/**
 * The admin chooses the channel of a company message.
 *
 * - `SKIPPED_MAILBOX_CLOSED` on `company_email_recipient_status_enum`: she
 *   chose the island.is mailbox and it is not open for the company. The
 *   message is not emailed instead, so this is its own skip reason rather
 *   than SKIPPED_NO_EMAIL.
 */
module.exports = {
  up: (queryInterface) => {
    return queryInterface.sequelize.query(`
      ALTER TYPE company_email_recipient_status_enum ADD VALUE IF NOT EXISTS 'SKIPPED_MAILBOX_CLOSED';
    `)
  },

  // PostgreSQL cannot drop an enum value, so SKIPPED_MAILBOX_CLOSED stays;
  // nothing writes it once the code that uses it is rolled back.
  down: () => Promise.resolve(),
}
