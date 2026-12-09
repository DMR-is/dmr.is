'use strict'

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface) {
    return await queryInterface.sequelize.query(`
    BEGIN;

    -- ============================================================
    -- report_result: kynsegin as a third gender (calculation v5)
    --
    -- Until v5 kynsegin were counted with women in every figure. From v5 there
    -- are three genders with every gap measured against men, and only men vs
    -- women binding (the 3,9% test and the úrbótaáætlun). Two frozen
    -- snapshots carry what v5 adds:
    --
    -- neutral_comparison_snapshot — men vs kynsegin, for information only: the
    --   same Oaxaca-Blinder method over a pairwise men + kynsegin fit, with no
    --   verdict and no lágmarksmengi. NULL when the report has no kynsegin.
    --
    -- pay_dispersion_basis_snapshot — the gender-blind fit over EVERY employee
    --   that ábendingar are measured against, and the chart's points. Ábendingar
    --   used to read the binding fit, which is now men + women only.
    --
    -- Both NULLABLE, with no backfill: reports submitted before v5 keep their
    -- frozen figures. calculation_version is what tells a v4 row from a v5
    -- one: pay_dispersion_basis_snapshot is set on every v5 row, but
    -- neutral_comparison_snapshot is also NULL on a v5 report with no kynsegin.
    --
    -- down is for rolling back before release only: once a v5 report is filed
    -- it would drop snapshots that cannot be recomputed, leaving rows that
    -- still say v5. So down refuses while any v5 row exists.
    -- ============================================================

    ALTER TABLE report_result
      ADD COLUMN neutral_comparison_snapshot JSONB NULL,
      ADD COLUMN pay_dispersion_basis_snapshot JSONB NULL;

    COMMENT ON COLUMN report_result.neutral_comparison_snapshot IS
      'Frosinn samanburður karla og kynsegin (til upplýsinga, ekki bindandi): óleiðréttur og leiðréttur launamunur, meðaltímakaup og fjöldi. NULL ef engir kynsegin eru í gögnunum eða skýrslan er eldri en v5.';

    COMMENT ON COLUMN report_result.pay_dispersion_basis_snapshot IS
      'Frosin kynhlutlaus aðhvarfslína yfir allt starfsfólk, sem ábendingar eru mældar við, og frávik hvers starfsmanns. NULL á skýrslum eldri en v5.';

    COMMIT;
    `)
  },

  async down(queryInterface) {
    return await queryInterface.sequelize.query(`
    BEGIN;

    -- Lock first, so a filing in progress either commits before the check sees
    -- the table or waits until the rollback is done. Checking first would let
    -- one commit in the gap before ALTER TABLE takes its lock and lose its
    -- snapshots.
    LOCK TABLE report_result IN ACCESS EXCLUSIVE MODE;

    DO $$
    BEGIN
      IF EXISTS (SELECT 1 FROM report_result WHERE calculation_version = 'v5') THEN
        RAISE EXCEPTION 'report_result has v5 rows; dropping the kynsegin snapshots would lose figures that cannot be recomputed';
      END IF;
    END
    $$;

    ALTER TABLE report_result
      DROP COLUMN neutral_comparison_snapshot,
      DROP COLUMN pay_dispersion_basis_snapshot;

    COMMIT;
    `)
  },
}
