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
 * date, started with the launch cohort, and last written after the cohort ended
 * (the wipe bumped updated_at). A subscriber who has renewed is active with a
 * new end date and is not touched. Anyone outside the cohort keeps a null end
 * date rather than getting the cohort's.
 *
 * Run it once more by hand after the rollout: until every task runs this
 * release, a sign-in on an old task can clear a restored date again. Reconcile
 * first, because an admin can reactivate a cleared subscriber open-ended and
 * close them again, and that row matches the WHERE too:
 *
 * 1. Run the WHERE as a SELECT of ids.
 * 2. Keep the ids whose expiry the logs record ("Subscriber subscription has
 *    expired" with this end date) and that no admin has activated since
 *    ("Subscriber activated by admin").
 * 3. Run the UPDATE below with AND ID IN (...) for those ids.
 *
 * The WHERE is evaluated at write time, so a subscriber who has renewed by
 * then is not touched.
 */

const LAUNCH_COHORT_FROM = '2025-12-01T12:00:00.906261Z'
const LAUNCH_COHORT_END = '2026-12-06T13:10:19.906Z'

module.exports = {
  up: (queryInterface) => {
    return queryInterface.sequelize.query(`
      BEGIN;

      UPDATE LEGAL_GAZETTE_SUBSCRIBERS
      SET SUBSCRIBED_TO = '${LAUNCH_COHORT_END}'
      WHERE IS_ACTIVE = FALSE
        AND SUBSCRIBED_TO IS NULL
        AND SUBSCRIBED_FROM = '${LAUNCH_COHORT_FROM}'
        AND UPDATED_AT >= '${LAUNCH_COHORT_END}';

      COMMENT ON COLUMN LEGAL_GAZETTE_SUBSCRIBERS.SUBSCRIBED_TO IS
        'Date when the subscription ends or ended. Kept after expiry. NULL means no end date.';

      COMMIT;
    `)
  },

  // Down leaves the restored dates in place. They are the dates those
  // subscriptions really ended, and a launch subscriber deactivated before the
  // cohort ended, or expired after this release, holds the same value: down
  // cannot tell which rows up wrote. The code before this release clears an
  // expired subscriber's date itself at the next sign-in.
  down: (queryInterface) => {
    return queryInterface.sequelize.query(`
      COMMENT ON COLUMN LEGAL_GAZETTE_SUBSCRIBERS.SUBSCRIBED_TO IS
        'Date when subscription ended. NULL means subscription is still active';
    `)
  },
}
