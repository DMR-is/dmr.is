import {
  MAX_STEPS,
  MAX_TOTAL_SUB_CRITERIA,
} from '../../report-excel/workbook.schema'

/**
 * Criteria on one draft. More than the workbook's `MAX_CRITERIA`: the
 * application form lets an employer add personal criteria as needed.
 */
export const MAX_DRAFT_CRITERIA = 20

/** Commands in one sync list. The client chunks larger sets of employees. */
export const MAX_SYNC_COMMANDS = 1000

/** Room for replacing every step of a full draft in one batch. */
export const MAX_STEP_COMMANDS = 2 * MAX_TOTAL_SUB_CRITERIA * MAX_STEPS
