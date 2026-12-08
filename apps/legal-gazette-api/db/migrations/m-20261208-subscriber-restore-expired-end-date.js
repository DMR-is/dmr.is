'use strict'

/**
 * Until this release, expiry set subscribed_to to NULL at the subscriber's
 * first sign-in after it had passed. It now keeps the date, so the renewal
 * page can show when a subscription ran out.
 *
 * The only subscriptions that have run out so far are the automatic ones given
 * to existing subscribers at launch, which all ended at LAUNCH_COHORT_END.
 * Every wipe logged the date it removed, and all of them carry this value.
 *
 * A row is restored only if expiry could have wiped it: inactive, with no end
 * date, with a start date (it had a subscription), and last written after the
 * cohort ended (the wipe bumped updated_at). A subscriber who has renewed is
 * active with a new end date and is not touched.
 */

const LAUNCH_COHORT_END = '2026-12-06T13:10:19.906Z'

module.exports = {
  up: (queryInterface) => {
    return queryInterface.sequelize.query(`
      BEGIN;

      UPDATE LEGAL_GAZETTE_SUBSCRIBERS
      SET SUBSCRIBED_TO = '${LAUNCH_COHORT_END}'
      WHERE IS_ACTIVE = FALSE
        AND SUBSCRIBED_TO IS NULL
        AND SUBSCRIBED_FROM IS NOT NULL
        AND UPDATED_AT >= '${LAUNCH_COHORT_END}';

      COMMENT ON COLUMN LEGAL_GAZETTE_SUBSCRIBERS.SUBSCRIBED_TO IS
        'Date when the subscription ends or ended. Kept after expiry. NULL means no end date.';

      COMMIT;
    `)
  },

  down: (queryInterface) => {
    return queryInterface.sequelize.query(`
      BEGIN;

      UPDATE LEGAL_GAZETTE_SUBSCRIBERS
      SET SUBSCRIBED_TO = NULL
      WHERE IS_ACTIVE = FALSE
        AND SUBSCRIBED_TO = '${LAUNCH_COHORT_END}';

      COMMENT ON COLUMN LEGAL_GAZETTE_SUBSCRIBERS.SUBSCRIBED_TO IS
        'Date when subscription ended. NULL means subscription is still active';

      COMMIT;
    `)
  },
}
