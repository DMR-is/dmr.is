'use strict'

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface) {
    return await queryInterface.sequelize.query(`
    BEGIN;

    -- Where the decision on a partner-client application is emailed.
    -- Optional: given by the applicant on My Pages. Applications without
    -- one, including every row from before this column, get no email.
    ALTER TABLE doe_partner_client_application
      ADD COLUMN contact_email TEXT DEFAULT NULL;

    COMMIT;
    `)
  },

  async down(queryInterface) {
    return await queryInterface.sequelize.query(`
    BEGIN;

    ALTER TABLE doe_partner_client_application
      DROP COLUMN IF EXISTS contact_email;

    COMMIT;
    `)
  },
}
