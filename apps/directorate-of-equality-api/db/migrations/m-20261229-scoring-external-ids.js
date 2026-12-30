'use strict'

/**
 * Lets a caller of the partner API name the parts of a scoring model by its own
 * ids (`externalId`), next to ours.
 *
 * Each value is optional and unique within the scope it is looked up in: a model
 * within its company, a criterion, sub-criterion and job within the model, and a
 * þrep within its scale, since a þrep is only ever named beside its
 * sub-criterion.
 *
 * `scoring_sub_criterion` had no column naming its model, so uniqueness across
 * the model could not be an index. It gets `scoring_model_id`, copied from its
 * criterion. The composite foreign key replaces the single-column one and keeps
 * the pair in agreement.
 *
 * @type {import('sequelize-cli').Migration}
 */
module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.query(`
      BEGIN;

      ALTER TABLE scoring_model ADD COLUMN IF NOT EXISTS external_id TEXT;
      ALTER TABLE scoring_criterion ADD COLUMN IF NOT EXISTS external_id TEXT;
      ALTER TABLE scoring_sub_criterion ADD COLUMN IF NOT EXISTS external_id TEXT;
      ALTER TABLE scoring_sub_criterion_step ADD COLUMN IF NOT EXISTS external_id TEXT;
      ALTER TABLE scoring_role ADD COLUMN IF NOT EXISTS external_id TEXT;

      ALTER TABLE scoring_sub_criterion ADD COLUMN IF NOT EXISTS scoring_model_id UUID;

      UPDATE scoring_sub_criterion sub
      SET scoring_model_id = criterion.scoring_model_id
      FROM scoring_criterion criterion
      WHERE criterion.id = sub.scoring_criterion_id
        AND sub.scoring_model_id IS NULL;

      ALTER TABLE scoring_sub_criterion ALTER COLUMN scoring_model_id SET NOT NULL;

      -- Redundant as a uniqueness claim, since id is the primary key. Postgres
      -- needs it as the target of the composite foreign key below.
      ALTER TABLE scoring_criterion
        ADD CONSTRAINT scoring_criterion_id_model_key
        UNIQUE (id, scoring_model_id);

      ALTER TABLE scoring_sub_criterion
        DROP CONSTRAINT IF EXISTS scoring_sub_criterion_scoring_criterion_id_fkey;

      ALTER TABLE scoring_sub_criterion
        ADD CONSTRAINT scoring_sub_criterion_criterion_matches_model_fkey
        FOREIGN KEY (scoring_criterion_id, scoring_model_id)
        REFERENCES scoring_criterion (id, scoring_model_id)
        ON DELETE CASCADE;

      COMMENT ON COLUMN scoring_sub_criterion.scoring_model_id IS
        'Copied from the criterion so external_id can be unique across the model. The composite FK scoring_sub_criterion_criterion_matches_model_fkey keeps the two in agreement.';

      CREATE UNIQUE INDEX IF NOT EXISTS scoring_model_external_id_idx
        ON scoring_model (company_id, external_id)
        WHERE external_id IS NOT NULL;

      CREATE UNIQUE INDEX IF NOT EXISTS scoring_criterion_external_id_idx
        ON scoring_criterion (scoring_model_id, external_id)
        WHERE external_id IS NOT NULL;

      CREATE UNIQUE INDEX IF NOT EXISTS scoring_sub_criterion_external_id_idx
        ON scoring_sub_criterion (scoring_model_id, external_id)
        WHERE external_id IS NOT NULL;

      CREATE UNIQUE INDEX IF NOT EXISTS scoring_sub_criterion_step_external_id_idx
        ON scoring_sub_criterion_step (scoring_sub_criterion_id, external_id)
        WHERE external_id IS NOT NULL;

      CREATE UNIQUE INDEX IF NOT EXISTS scoring_role_external_id_idx
        ON scoring_role (scoring_model_id, external_id)
        WHERE external_id IS NOT NULL;

      COMMIT;
    `)
  },

  // Loses every stored external id. scoring_model_id is a copy, so nothing else
  // is lost.
  async down(queryInterface) {
    await queryInterface.sequelize.query(`
      BEGIN;

      ALTER TABLE scoring_sub_criterion
        DROP CONSTRAINT IF EXISTS scoring_sub_criterion_criterion_matches_model_fkey;

      ALTER TABLE scoring_sub_criterion
        ADD CONSTRAINT scoring_sub_criterion_scoring_criterion_id_fkey
        FOREIGN KEY (scoring_criterion_id)
        REFERENCES scoring_criterion (id)
        ON DELETE CASCADE;

      ALTER TABLE scoring_criterion
        DROP CONSTRAINT IF EXISTS scoring_criterion_id_model_key;

      -- The unique indexes go with their columns.
      ALTER TABLE scoring_sub_criterion DROP COLUMN IF EXISTS scoring_model_id;

      ALTER TABLE scoring_role DROP COLUMN IF EXISTS external_id;
      ALTER TABLE scoring_sub_criterion_step DROP COLUMN IF EXISTS external_id;
      ALTER TABLE scoring_sub_criterion DROP COLUMN IF EXISTS external_id;
      ALTER TABLE scoring_criterion DROP COLUMN IF EXISTS external_id;
      ALTER TABLE scoring_model DROP COLUMN IF EXISTS external_id;

      COMMIT;
    `)
  },
}
