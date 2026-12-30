/**
 * Parser constants for the salary-report Excel template.
 *
 * The template itself is a hand-authored xlsx (`template.xlsx`) shipped as a
 * static asset. This file does NOT describe the template's layout — it
 * captures only what the parser needs to walk the template reliably:
 *
 * - **Named ranges**: stable anchors (`VIDMID_TABLE`, `SUB_PARENT`, etc.) the
 *   parser reads instead of hard-coded cell addresses. These survive minor
 *   hand-edits (row inserts, column resizes) far better than A1 refs.
 * - **Sheet names**: the Icelandic tab labels the workbook ships with.
 * - **Translation maps**: Icelandic display strings ↔ internal enums. The
 *   template exposes Icelandic to users ("Karl", "Grunnskólapróf", …); the
 *   API contract exposes enums (`MALE`, `COMPULSORY`, …). One translation
 *   layer, both directions, defined here.
 * - **Score formula**: the canonical derivation of a step's numeric score
 *   from `(stepOrder, numSteps, subWeightPct)`. Server always computes this
 *   — never user-input.
 *
 * Anything describing layout (row counts, column widths, validation bounds,
 * header text) lives in the xlsx, not here.
 */

import { MAX_CELL_TEXT_LENGTH } from '../import-upload/load-workbook'
import { GenderEnum } from '../report/models/report.model'
import { ReportCriterionTypeEnum } from '../report-criterion/models/report-criterion.model'

/**
 * Factor mapping a sub-criterion's weight percent to its max score.
 *
 *   max_score(sub)          = sub.weightPct × SCORE_FACTOR
 *   step_score(sub, order)  = (order / sub.numSteps) × max_score(sub)
 *
 * Derived from the UI convention "10% = 100 stig": a criterion with 10%
 * weight can contribute up to 100 points, so a full report (100% total
 * weight) sums to 1000 points max.
 */
export const SCORE_FACTOR = 10

export const computeStepScore = (
  stepOrder: number,
  numSteps: number,
  subWeightPct: number,
): number => (stepOrder / numSteps) * subWeightPct * SCORE_FACTOR

/**
 * The score of every stored step, by step id. For drafts, which are edited a row
 * at a time and so may hold gaps in `order`: the step's place on its scale counts,
 * not the number itself.
 *
 * ⚠️ Not {@link computeStepScore}, and not rounded, on purpose. This is the
 * arithmetic the portal uses, in the same order, and the column does the rounding.
 * Another order of operations, or rounding here, can move a stored score by 0.01.
 */
export const deriveStepScores = (
  subCriteria: readonly { id: string; weight: number }[],
  steps: readonly { id: string; reportSubCriterionId: string; order: number }[],
): Map<string, number> => {
  const stepsBySub = new Map<string, { id: string; order: number }[]>()
  for (const step of steps) {
    const scale = stepsBySub.get(step.reportSubCriterionId)
    if (scale) {
      scale.push(step)
    } else {
      stepsBySub.set(step.reportSubCriterionId, [step])
    }
  }

  const scores = new Map<string, number>()
  for (const { id, weight } of subCriteria) {
    const scale = stepsBySub.get(id) ?? []
    // `order` is not unique in the database, so ties break on id.
    scale.sort((a, b) => a.order - b.order || (a.id < b.id ? -1 : 1))
    const perStep = (weight * SCORE_FACTOR) / scale.length
    scale.forEach((step, index) => scores.set(step.id, (index + 1) * perStep))
  }
  return scores
}

/**
 * Inclusive bounds on the number of steps (þrep) a sub-criterion may define.
 * Enforced against a single source of truth by the Excel parser (on `Fjöldi
 * þrepa`) and the service-side pre-flight guard
 * (`assertParsedPayloadIntegrity`); draft sync applies the maximum. The DB itself is intentionally
 * unconstrained so extreme edge cases can still be persisted manually.
 */
export const MIN_STEPS = 2
export const MAX_STEPS = 8

/**
 * Capacity ceilings on a single report. These are deliberately generous
 * "sanity" limits, not domain rules — a report should never come close in
 * practice. Their job is to (a) reject nonsensical / adversarial uploads with
 * a clear error instead of silently truncating, and (b) stay consistent with
 * how many rows/columns the Excel template physically provisions:
 *
 * - Roles → rows on Starfsmat (105 provisioned; rows 6–110).
 * - Personal sub-criteria → column pairs on Einstaklingsmat (25 provisioned).
 * - Sub-criteria (job + personal) share the Undirviðmið sheet (200 rows; 6–205).
 * - Criteria → Viðmið rows (4 mandatory job-based + 1 personal).
 * - Employees → Launagögn rows (500 provisioned; rows 6–505).
 *
 * ⚠️ Launagögn and Einstaklingsmat are provisioned in step: 500 rows to ENTER
 * employees (6–505) and 505 to CLASSIFY them (6–510). The margin is 5 rows, so
 * an employer who extends Launagögn past row 505 must extend Einstaklingsmat
 * too — `parseEmployeeClassifications` errors on the shortfall rather than
 * scoring incompletely, because a blank matrix cell means "no assignment".
 * (Launagögn shipped only 50 rows until the template provisioned 500; reasoning
 * that still assumes the 10× gap between entering and classifying is stale.)
 * Measured off `template.xlsx`, not assumed.
 *
 * ⚠️ `MAX_PERSONAL_SUB_CRITERIA` (100) deliberately EXCEEDS what the template
 * provisions (25 pairs, cols F–BC). The two limits mean different things: this
 * is the domain ceiling, while the parser separately rejects more pairs than
 * the uploaded sheet physically carries, with a message naming that number.
 * Likewise `MAX_EMPLOYEES` (10 000) exceeds the 500 rows Launagögn ships —
 * employers with more staff extend the sheets themselves, so the shipped row
 * count is provisioning, never capacity. See `classifications.parser.ts`.
 *
 * Enforced centrally in `assertParsedPayloadIntegrity` so both the Excel
 * import path and the application submit path share one source of truth, and by
 * `ReportDraftLimitsService` through the same functions for draft sync, which
 * allows more criteria (`MAX_DRAFT_CRITERIA`). The
 * DB itself stays unconstrained (see MIN_STEPS/MAX_STEPS note above).
 */
export const MAX_SUB_CRITERIA_PER_CRITERION = 25
export const MAX_CRITERIA = 5
export const MAX_PERSONAL_CRITERIA = 1
export const MAX_TOTAL_SUB_CRITERIA = 200
export const MAX_ROLES = 100
export const MAX_PERSONAL_SUB_CRITERIA = 100
export const MAX_EMPLOYEES = 10000

/**
 * Longest title accepted, on every channel: criteria, sub-criteria, jobs, fields
 * and departments, and in a draft outlier groups and signatures.
 */
export const MAX_TITLE_LENGTH = 256

/** Longest description accepted, on every channel. */
export const MAX_DESCRIPTION_LENGTH = MAX_CELL_TEXT_LENGTH

/** Inclusive bounds on one weight, in percent. */
export const MIN_WEIGHT = 0
export const MAX_WEIGHT = 100

/**
 * Sheet names the template ships with. Keyed in English for code, valued in
 * Icelandic to match the file. `IGNORE` sheets are not parsed.
 */
export const SHEETS = {
  INSTRUCTIONS: 'Leiðbeiningar',
  CRITERIA: 'Viðmið',
  SUB_CRITERIA: 'Undirviðmið',
  EMPLOYEES: 'Launagögn',
  ROLE_CLASSIFICATION: 'Starfsmat',
  EMPLOYEE_CLASSIFICATION: 'Einstaklingsmat',
  OVERVIEW: 'Yfirlit',
  SUB_CRITERIA_CATALOG: 'Viðmiðalisti (Lýsigögn)',
} as const

/**
 * Named ranges defined in the template. The parser should look these up by
 * name on the loaded workbook rather than hard-coding cell addresses — the
 * named ranges are the template's stable contract.
 */
export const NAMED_RANGES = {
  SCALE: 'KVARDI',
  CRITERIA_TABLE: 'VIDMID_TABLE',
  CRITERIA_NAMES: 'VIDMID_NAMES',
  SUB_PARENT: 'SUB_PARENT',
  SUB_NAME: 'SUB_NAME',
  SUB_WEIGHT: 'SUB_WEIGHT',
  SUB_NSTEPS: 'SUB_NSTEPS',
  SUB_TYPE: 'SUB_TYPE',
  EMPLOYEE_NUMBER: 'EMP_NUM',
  EMPLOYEE_NAME: 'EMP_NAME',
  EMPLOYEE_JOB: 'EMP_JOB',
  EMPLOYEE_GENDER: 'EMP_KYN',
  JOB_TITLES: 'JOB_TITLES',
  JOB_TOTALS: 'JOB_TOTALS',
  // Step-input regions of the two classification matrices. The parser reads
  // these instead of hard-coded column letters so role / personal-sub
  // capacity is driven by the template's geometry, not code constants.
  ROLE_STEP_INPUTS: 'ROLE_STEP_INPUTS',
  EMP_STEP_INPUTS: 'EMP_STEP_INPUTS',
  /**
   * Points at `Leiðbeiningar!C4`, the VISIBLE mirror of the template version.
   * Read only as a fallback by `template-version.assert.ts` when the archive's
   * document properties have been dropped — see the tier table there.
   */
  TEMPLATE_VERSION: 'TemplateVersion',
} as const

/**
 * Header row number (1-based) for table-layout sheets. Row 2 is the sheet
 * title, row 3 is instructional text, row 4 is blank, row 5 is headers,
 * rows 6+ are data.
 */
export const TABLE_HEADER_ROW = 5
export const TABLE_FIRST_DATA_ROW = 6

/**
 * The four mandatory job-based criterion types every submission must contain.
 * Enforced by the semantic validator: rejects if any is missing from the
 * Viðmið sheet. Identified by enum value, not by title (titles are localized
 * user-facing strings and could drift).
 */
export const MANDATORY_JOB_BASED_CRITERIA: readonly ReportCriterionTypeEnum[] =
  [
    ReportCriterionTypeEnum.RESPONSIBILITY,
    ReportCriterionTypeEnum.STRAIN,
    ReportCriterionTypeEnum.CONDITION,
    ReportCriterionTypeEnum.COMPETENCE,
  ]

/**
 * Top-level criterion "Tegund" column values (`Starfsbundið` /
 * `Einstaklingsbundið`)
 * split criteria into two buckets. Job-based rows also carry a specific title
 * that maps to one of the four mandatory enum types; personal rows carry free
 * text titles and always resolve to `PERSONAL`.
 */
export const CRITERION_TEGUND = {
  JOB_BASED: 'Starfsbundið',
  PERSONAL: 'Einstaklingsbundið',
} as const

/**
 * Icelandic title → enum mapping for the four mandatory job-based criteria.
 * Missing a key here means the parser will reject the row as an unrecognised
 * job-based criterion title — exactly what we want, since Jafnréttisstofa
 * defines these titles and the employer cannot invent new ones.
 */
export const JOB_BASED_TITLE_TO_TYPE: Readonly<
  Record<string, ReportCriterionTypeEnum>
> = {
  Ábyrgð: ReportCriterionTypeEnum.RESPONSIBILITY,
  Álag: ReportCriterionTypeEnum.STRAIN,
  Vinnuaðstæður: ReportCriterionTypeEnum.CONDITION,
  Hæfni: ReportCriterionTypeEnum.COMPETENCE,
}

/**
 * Icelandic gender display → `GenderEnum`. The current template's dropdown is
 * `Karl, Kona, Kynsegin`; the legacy `Hlutlaust` label is kept as an accepted
 * alias so uploads authored against older templates (or rows already carrying
 * that value) still map to `NEUTRAL` instead of being rejected as unknown.
 */
export const GENDER_DISPLAY_TO_ENUM: Readonly<Record<string, GenderEnum>> = {
  Karl: GenderEnum.MALE,
  Kona: GenderEnum.FEMALE,
  Kynsegin: GenderEnum.NEUTRAL,
  Hlutlaust: GenderEnum.NEUTRAL,
}

export const GENDER_ENUM_TO_DISPLAY: Readonly<Record<GenderEnum, string>> = {
  [GenderEnum.MALE]: 'Karl',
  [GenderEnum.FEMALE]: 'Kona',
  [GenderEnum.NEUTRAL]: 'Kynsegin',
}
