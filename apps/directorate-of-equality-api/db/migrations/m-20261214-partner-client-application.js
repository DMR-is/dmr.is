'use strict'

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface) {
    return await queryInterface.sequelize.query(`
    BEGIN;

    -- ============================================================
    -- Applications to become a partner client (þjónustuaðili).
    --
    -- An organisation signed in to island.is My Pages asks to be
    -- approved as a provider and names its payroll system. A DoE admin
    -- approves or rejects it. Approval is still Jafnréttisstofa's
    -- commercial decision: only an approval creates a
    -- doe_partner_client row, and the admin-only path is unchanged.
    --
    -- The row is its own audit record. A decision is stamped once and
    -- never rewritten; applying again after a rejection is a new row.
    -- ============================================================

    CREATE TYPE doe_partner_client_application_status_enum AS ENUM (
      'PENDING',
      'APPROVED',
      'REJECTED'
    );

    CREATE TABLE doe_partner_client_application (
      id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
      created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
      updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,

      -- The applying organisation, from the login token's subject, never
      -- from the request body. Not a company FK, for the same reason as
      -- doe_partner_client.national_id: a firm need not be an employer.
      national_id TEXT NOT NULL,
      name TEXT NOT NULL,

      payroll_system_name TEXT NOT NULL,

      -- The person who submitted: the actor under procuration, else the
      -- organisation itself. Name snapshotted from the token.
      submitted_by_national_id TEXT NOT NULL,
      submitted_by_name TEXT DEFAULT NULL,

      status doe_partner_client_application_status_enum NOT NULL DEFAULT 'PENDING',

      decided_at TIMESTAMPTZ DEFAULT NULL,
      decided_by_user_id UUID DEFAULT NULL REFERENCES doe_user(id),
      rejection_reason TEXT DEFAULT NULL,

      -- The client an approval created.
      partner_client_id UUID DEFAULT NULL REFERENCES doe_partner_client(id),

      CONSTRAINT doe_partner_client_application_decision_chk CHECK (
        (status = 'PENDING' AND decided_at IS NULL AND decided_by_user_id IS NULL)
        OR (status <> 'PENDING' AND decided_at IS NOT NULL AND decided_by_user_id IS NOT NULL)
      ),

      CONSTRAINT doe_partner_client_application_client_chk CHECK (
        (status = 'APPROVED') = (partner_client_id IS NOT NULL)
      ),

      CONSTRAINT doe_partner_client_application_reason_chk CHECK (
        rejection_reason IS NULL OR status = 'REJECTED'
      ),

      CONSTRAINT doe_partner_client_application_payroll_not_blank_chk CHECK (
        length(btrim(payroll_system_name)) > 0
      )
    );

    -- One open application per organisation. Decided ones stay as audit.
    CREATE UNIQUE INDEX doe_partner_client_application_pending_uq
      ON doe_partner_client_application (national_id)
      WHERE status = 'PENDING';

    -- An approval creates one firm, so a firm comes from at most one
    -- application. Also indexes the foreign key.
    CREATE UNIQUE INDEX doe_partner_client_application_partner_client_uq
      ON doe_partner_client_application (partner_client_id);

    -- The admin list reads newest first.
    CREATE INDEX doe_partner_client_application_created_at_idx
      ON doe_partner_client_application (created_at DESC);

    -- Copied from the approved application, shown to companies choosing
    -- a provider. Null for firms approved before applications existed
    -- and for firms an admin creates directly.
    ALTER TABLE doe_partner_client
      ADD COLUMN payroll_system_name TEXT DEFAULT NULL;

    COMMIT;
    `)
  },

  async down(queryInterface) {
    return await queryInterface.sequelize.query(`
    BEGIN;

    ALTER TABLE doe_partner_client DROP COLUMN IF EXISTS payroll_system_name;
    DROP TABLE IF EXISTS doe_partner_client_application;
    DROP TYPE IF EXISTS doe_partner_client_application_status_enum;

    COMMIT;
    `)
  },
}
