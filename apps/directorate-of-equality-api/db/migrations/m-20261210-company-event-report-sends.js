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
 * they record the outbox's own values. A REPORT_NOTICE_* row must name its
 * notice (CHECK). `report_id` cannot be required the same way: it is nulled
 * when the report is deleted.
 */
module.exports = {
  async up(queryInterface) {
    // One statement per value, outside the transaction below: a new enum
    // value is only usable once the ADD VALUE that created it has committed,
    // and the CHECK names two of them.
    for (const value of [
      'REPORT_NOTICE_SENT',
      'REPORT_NOTICE_FAILED',
      'COMMENT_NOTIFICATION_SENT',
      'COMMENT_NOTIFICATION_FAILED',
      'COMMENT_NOTIFICATION_SKIPPED',
    ]) {
      await queryInterface.sequelize.query(
        `ALTER TYPE company_event_type_enum ADD VALUE IF NOT EXISTS '${value}';`,
      )
    }

    await queryInterface.sequelize.query(`
      BEGIN;

      ALTER TABLE company_event
        ADD COLUMN IF NOT EXISTS report_id UUID
          REFERENCES report(id) ON DELETE SET NULL,
        ADD COLUMN IF NOT EXISTS notice_kind notice_outbox_kind_enum,
        ADD COLUMN IF NOT EXISTS channel notice_outbox_channel_enum;

      COMMENT ON COLUMN company_event.report_id IS 'The report a REPORT_NOTICE_* or COMMENT_NOTIFICATION_* event is about; null on other events, and once the report is deleted.';
      COMMENT ON COLUMN company_event.notice_kind IS 'Which notice a REPORT_NOTICE_* event records (receipt, approval, denial); null on every other event.';
      COMMENT ON COLUMN company_event.channel IS 'How a REPORT_NOTICE_SENT or COMMENT_NOTIFICATION_SENT went out: EMAIL or MAILBOX; null on every other event.';

      CREATE INDEX IF NOT EXISTS company_event_report_id_idx
        ON company_event (report_id)
        WHERE report_id IS NOT NULL;

      DO $$
      BEGIN
        IF NOT EXISTS (
          SELECT 1 FROM pg_constraint
          WHERE conname = 'company_event_report_notice_kind_chk'
        ) THEN
          ALTER TABLE company_event
            ADD CONSTRAINT company_event_report_notice_kind_chk CHECK (
              event_type NOT IN ('REPORT_NOTICE_SENT', 'REPORT_NOTICE_FAILED')
              OR notice_kind IS NOT NULL
            );
        END IF;
      END $$;

      COMMIT;
    `)
  },

  // PostgreSQL cannot drop an enum value, so the five event types stay;
  // nothing writes them once the code that uses them is rolled back. Rows
  // already written with them stay too, and show as an unknown event.
  async down(queryInterface) {
    await queryInterface.sequelize.query(`
      BEGIN;

      ALTER TABLE company_event
        DROP CONSTRAINT IF EXISTS company_event_report_notice_kind_chk;

      DROP INDEX IF EXISTS company_event_report_id_idx;

      ALTER TABLE company_event
        DROP COLUMN IF EXISTS channel,
        DROP COLUMN IF EXISTS notice_kind,
        DROP COLUMN IF EXISTS report_id;

      COMMIT;
    `)
  },
}
