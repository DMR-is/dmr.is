'use strict'

/**
 * `company_email.unrecorded_recipient_id`: the recipient a batch was
 * delivering when it ended early, whose outcome could not be written even
 * once more. Its message may be out, so the sweeps that fail a batch's
 * leftover PENDING rows (at its end, and the resume task's later re-sweep)
 * pass over it rather than offer to send it again. Null on every other batch.
 *
 * SET NULL: recipient rows go only with their batch (ON DELETE CASCADE), so
 * this never outlives one in practice.
 */
module.exports = {
  up: (queryInterface) => {
    return queryInterface.sequelize.query(`
      ALTER TABLE company_email
        ADD COLUMN IF NOT EXISTS unrecorded_recipient_id UUID
          REFERENCES company_email_recipient(id) ON DELETE SET NULL;
    `)
  },

  down: (queryInterface) => {
    return queryInterface.sequelize.query(`
      ALTER TABLE company_email DROP COLUMN IF EXISTS unrecorded_recipient_id;
    `)
  },
}
