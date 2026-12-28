import {
  MAX_STEPS,
  MAX_TOTAL_SUB_CRITERIA,
} from '../../report-excel/workbook.schema'

/**
 * Criteria on one draft. More than the workbook's `MAX_CRITERIA`: the
 * application form lets an employer add personal criteria as needed.
 */
export const MAX_DRAFT_CRITERIA = 20

/**
 * Outlier groups on one draft. The workbook has no groups, so unlike the other
 * draft limits this one has no counterpart in `workbook.schema.ts`.
 */
export const MAX_OUTLIER_GROUPS = 1000

/** Commands in one sync list. The client chunks larger sets of employees. */
export const MAX_SYNC_COMMANDS = 1000

/** Room for replacing every step of a full draft in one batch. */
export const MAX_STEP_COMMANDS = 2 * MAX_TOTAL_SUB_CRITERIA * MAX_STEPS

/** Free text on an outlier group: the reason and the planned action. */
export const MAX_OUTLIER_TEXT_LENGTH = 10_000
