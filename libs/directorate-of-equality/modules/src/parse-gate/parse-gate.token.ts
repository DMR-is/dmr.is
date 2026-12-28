import { Semaphore } from '@dmr.is/utils-server/semaphore'

/**
 * Injection token for the process-wide parse gate.
 *
 * It covers a workbook's whole time in memory, the download as well as the
 * exceljs parse. A slot is permission to *hold a workbook*, not permission to
 * parse one, which is why the consumers acquire before calling `fetchWorkbook`:
 * a queued caller holding its buffer would put the memory outside the bound.
 *
 * Two heap figures appear around this code and they are not in conflict:
 * ~350MB is what the real template *measured* at, dominated by the exceljs
 * model for a wide, styled, multi-sheet workbook rather than by the data;
 * ~256MB is the *derived* bound, `MAX_INFLATED_ARCHIVE_BYTES` times exceljs's
 * ~8x retention. The budget is built from the derived number, because it is the
 * one an upload cannot exceed. See `import-upload/archive-budget.ts`.
 *
 * Lives in its own file so a consumer can inject the gate without importing
 * `parse-gate.core.module`, which would pull the module into whatever graph
 * the importer belongs to.
 */
export const PARSE_GATE = Symbol('PARSE_GATE')

/** What {@link PARSE_GATE} resolves to. */
export type ParseGate = Semaphore
