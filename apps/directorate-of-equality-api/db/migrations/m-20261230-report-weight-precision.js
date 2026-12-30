'use strict'

/**
 * Widens the weight columns on a report's scoring tree so that 100 fits.
 *
 * `DECIMAL(6,4)` holds at most 99.9999, and 100 is a legal weight for a criterion
 * or a sub-criterion. `NUMERIC(7,4)` keeps the same four decimal places, so stored
 * values do not change. `scoring_sub_criterion.weight` got the same type in
 * `m-20260915-scoring-weight-precision`.
 *
 * @type {import('sequelize-cli').Migration}
 */
module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.query(`
      BEGIN;

      ALTER TABLE report_criterion
        ALTER COLUMN weight TYPE NUMERIC(7, 4);

      ALTER TABLE report_sub_criterion
        ALTER COLUMN weight TYPE NUMERIC(7, 4);

      COMMIT;
    `)
  },

  async down(queryInterface) {
    await queryInterface.sequelize.query(`
      BEGIN;

      -- Fails when a stored weight is 100, rather than changing it.
      ALTER TABLE report_criterion
        ALTER COLUMN weight TYPE NUMERIC(6, 4);

      ALTER TABLE report_sub_criterion
        ALTER COLUMN weight TYPE NUMERIC(6, 4);

      COMMIT;
    `)
  },
}
