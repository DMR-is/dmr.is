'use strict'

/**
 * Every letter and email a company is sent lands on its timeline.
 *
 * Reminders and company messages already did. These are the rest:
 *
 * - `REPORT_NOTICE_SENT` / `REPORT_NOTICE_FAILED`: the notice outbox settled
 *   a report's receipt, approval or denial, sent or given up on.
 * - `COMMENT_NOTIFICATION_SENT` / `_FAILED` / `_SKIPPED`: a reviewer's
 *   external comment emailed to the report's contact, the send failed, or
 *   the report had no usable address.
 *
 * And three columns, so those rows say what they are about rather than
 * packing it into `reason`:
 *
 * - `report_id`: the report. ON DELETE SET NULL: the record that a letter
 *   went out outlives the report it was about.
 * - `notice_kind`: which notice, on REPORT_NOTICE_* rows.
 * - `channel`: EMAIL or MAILBOX, on rows where something was sent.
 *
 * `notice_kind` and `channel` reuse the notice outbox's enum types, since
 * they record the outbox's own values.
 */
module.exports = {
  up: (queryInterface) => {
    return queryInterface.sequelize.query(`
      BEGIN;

      ALTER TYPE company_event_type_enum ADD VALUE IF NOT EXISTS 'REPORT_NOTICE_SENT';
      ALTER TYPE company_event_type_enum ADD VALUE IF NOT EXISTS 'REPORT_NOTICE_FAILED';
      ALTER TYPE company_event_type_enum ADD VALUE IF NOT EXISTS 'COMMENT_NOTIFICATION_SENT';
      ALTER TYPE company_event_type_enum ADD VALUE IF NOT EXISTS 'COMMENT_NOTIFICATION_FAILED';
      ALTER TYPE company_event_type_enum ADD VALUE IF NOT EXISTS 'COMMENT_NOTIFICATION_SKIPPED';

      ALTER TABLE company_event
        ADD COLUMN IF NOT EXISTS report_id UUID
          REFERENCES report(id) ON DELETE SET NULL,
        ADD COLUMN IF NOT EXISTS notice_kind notice_outbox_kind_enum,
        ADD COLUMN IF NOT EXISTS channel notice_outbox_channel_enum;

      CREATE INDEX IF NOT EXISTS company_event_report_id_idx
        ON company_event (report_id)
        WHERE report_id IS NOT NULL;

      COMMIT;
    `)
  },

  // PostgreSQL cannot drop an enum value, so the five event types stay;
  // nothing writes them once the code that uses them is rolled back. Rows
  // already written with them stay too, and show as an unknown event.
  down: (queryInterface) => {
    return queryInterface.sequelize.query(`
      BEGIN;

      DROP INDEX IF EXISTS company_event_report_id_idx;

      ALTER TABLE company_event
        DROP COLUMN IF EXISTS channel,
        DROP COLUMN IF EXISTS notice_kind,
        DROP COLUMN IF EXISTS report_id;

      COMMIT;
    `)
  },
}
