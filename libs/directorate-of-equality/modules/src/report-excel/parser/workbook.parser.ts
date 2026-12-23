/**
 * Top-level parser entrypoint — takes an uploaded xlsx buffer and returns
 * a fully-populated `ParsedReportDto` (or throws a `BadRequestException`
 * carrying a structured error list if anything in the workbook is invalid).
 *
 * ## Orchestration order
 *
 * 1. Load the workbook via exceljs.
 * 2. Parse criteria + sub-criteria (tree shape, step scores computed).
 * 3. Parse employees (Launagögn) — derives the role list as a side effect.
 *    Stop here if the counts are over the report's capacity limits.
 * 4. Parse role classifications (Starfsmat) — attaches step assignments
 *    to the roles produced in (3).
 * 5. Parse employee classifications (Einstaklingsmat) — attaches
 *    personal-sub assignments to the employees produced in (3).
 * 6. Run the semantic validator on the assembled tree.
 * 7. Throw on any accumulated errors, else return the `ParsedReportDto`.
 *
 * Report-level metadata (admin / contact details) and company identification
 * are NOT parsed here — they live in the app-system's auth context and are
 * owned by the submit flow, not by the Excel importer.
 */

import type ExcelJS from 'exceljs'
import JSZip from 'jszip'

import { BadRequestException } from '@nestjs/common'

import {
  ArchiveTooLargeError,
  assertArchiveWithinBudget,
  loadWorkbook,
  MAX_INFLATED_ARCHIVE_BYTES,
  WorkbookLimitEnum,
  WorkbookLimitError,
} from '../../import-upload'
import { ImportErrorDto } from '../dto/import-error.dto'
import { ParsedReportDto } from '../dto/parsed-report.dto'
import {
  validateCapacity,
  validateSemantics,
} from '../validators/semantic.validator'
import { NAMED_RANGES, SHEETS } from '../workbook.schema'
import {
  parseEmployeeClassifications,
  parseRoleClassifications,
} from './classifications.parser'
import { parseCriteriaTree } from './criteria.parser'
import { parseEmployees } from './employees.parser'
import { ErrorBag, shorten } from './errors'
import { assertWorkbookLayout } from './layout.assert'
import {
  checkTemplateVersion,
  readTemplateMetadata,
  type TemplateMetadata,
  TemplateVersionSourceEnum,
} from './template-version.assert'

/**
 * What `parseWorkbook` starts from before it has opened the archive, and what a
 * caller that only has a parsed workbook passes in.
 *
 * Not "no version" — the archive is only the FIRST of four sources
 * `resolveTemplateVersion` walks. The remaining three read the workbook itself
 * (the Leiðbeiningar mirror, the 2.0 column bands), which is exactly the case
 * of a file re-saved by an editor that discarded the custom document
 * properties. Passing this is asking for the gate to be decided by the sheet.
 *
 * Frozen because it is now one shared object rather than a literal rebuilt per
 * call. Nothing mutates a `TemplateMetadata` today — `resolveTemplateVersion`
 * returns fresh objects — and freezing keeps it that way loudly instead of
 * letting a future in-place edit leak across every caller.
 */
export const NO_TEMPLATE_METADATA: TemplateMetadata = Object.freeze({
  version: null,
  templateId: null,
  source: TemplateVersionSourceEnum.NONE,
})

const SHARED_STRINGS_PATH = 'xl/sharedStrings.xml'
const WORKSHEET_XML_RE = /^xl\/worksheets\/sheet\d+\.xml$/

/**
 * A shared-string cell together with its value —
 * `<c r="A1" s="3" t="s"><v>7</v></c>` — capturing the attribute run and the
 * index separately. `t="s"` is then tested against that capture by
 * `SHARED_STRING_TYPE_RE` rather than being matched inline.
 *
 * ## Why it is shaped like this
 *
 * This reads raw sheet XML before the workbook has been validated, so it has
 * to stay predictable on markup no spreadsheet editor would produce. Every
 * quantified run is bounded and excludes `<` and `>`, which keeps a match
 * attempt inside the tag it started in; runs left unbounded either side of
 * the value degrade badly on malformed input instead.
 *
 * Only one variable run precedes a literal (`[^<>]{0,512}`, then `>`), and
 * because that run cannot itself consume a `>`, a failed attempt unwinds in
 * one step rather than retrying every split. Keeping it to a single run —
 * instead of matching `t="s"` inline between two of them — is what makes that
 * hold, and is why the type test is a separate pass over the capture.
 *
 * A trailing `</c>` is deliberately not required: it never contributed to the
 * capture, and matching it would mean another unbounded run after the value.
 * The digit run is bounded for the same reason the ceiling below exists — the
 * parsed index decides the size of an allocation.
 *
 * ## Why `<f>` is spelled out
 *
 * `<f>` is the only element `CT_Cell` allows before `<v>`, and both its forms
 * are accepted here. Requiring whitespace instead would be correct for Excel
 * — which writes computed string results as `t="str"`, never `t="s"` — but
 * this guard exists for producers that emit `t="s"` without the table at all,
 * which is already outside what the schema permits, so their other habits
 * cannot be assumed either. Missing a cell is the harmful direction: the
 * synthesized table comes out short and the load fails.
 *
 * Tolerating arbitrary content instead of naming `<f>` would be worse, not
 * safer. A self-closing `<c t="s"/>` would then reach past itself into the
 * next cell's `<v>`, and an ordinary ISK amount there is large enough to trip
 * `MAX_SHARED_STRING_ENTRIES` and reject a workbook that was fine.
 */
const SHARED_STRING_CELL_RE =
  /<c\b([^<>]{0,512})>(?:<f\b[^<>]{0,512}(?:\/>|>[^<]{0,1024}<\/f>))?\s{0,64}<v>(\d{1,9})<\/v>/g
const SHARED_STRING_TYPE_RE = /\bt="s"/

/**
 * Ceiling on the blank shared-string table synthesized below.
 *
 * `emptySharedStringsXml` builds one array element per entry, so the index
 * read out of the sheet decides how large an allocation this makes. Malformed
 * markup can carry an index far past anything the workbook actually holds,
 * and an allocation that size fails in a way no `try`/`catch` here can turn
 * back into a 400 — so it is refused up front instead.
 *
 * 65536 is ~30x the template's own table (~2000 entries), so the limit is
 * unreachable from a real report while keeping the synthesized document to
 * about a megabyte.
 */
const MAX_SHARED_STRING_ENTRIES = 65_536

const workbookTooLarge = (): BadRequestException =>
  new BadRequestException({
    message:
      'Vinnubókin er of stór til lestrar — of mikið af gögnum í skránni.',
    errors: [
      {
        sheet: '(workbook)',
        row: null,
        column: null,
        message: `Uppsafnað magn afþjappaðra gagna fer yfir ${
          MAX_INFLATED_ARCHIVE_BYTES / (1024 * 1024)
        }MB.`,
      },
    ],
  })

/** The defined names the parsers below read; the rest are left unloaded. */
const READ_NAMES = [
  NAMED_RANGES.TEMPLATE_VERSION,
  NAMED_RANGES.CRITERIA_TABLE,
  NAMED_RANGES.SUB_PARENT,
  NAMED_RANGES.ROLE_STEP_INPUTS,
  NAMED_RANGES.EMP_STEP_INPUTS,
]

const LIMIT_MESSAGES: Readonly<Record<WorkbookLimitEnum, string>> = {
  [WorkbookLimitEnum.SHEETS]: 'of mörg blöð eru í henni',
  [WorkbookLimitEnum.ROWS]: 'of margar raðir eru í henni',
  [WorkbookLimitEnum.MERGED_CELLS]:
    'sameinaðir reitir (merged cells) ná yfir of stórt svæði',
  [WorkbookLimitEnum.NAMED_RANGES]:
    'nafngreind svæði (named ranges) ná yfir of marga reiti',
}

const workbookOverLimit = (limit: WorkbookLimitEnum): BadRequestException => {
  const message = `Ekki er hægt að lesa vinnubókina — ${LIMIT_MESSAGES[limit]}.`
  return new BadRequestException({
    message,
    errors: [{ sheet: '(workbook)', row: null, column: null, message }],
  })
}

const emptySharedStringsXml = (count: number): string => {
  const items = Array.from({ length: count }, () => '<si><t></t></si>').join('')
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${count}" uniqueCount="${count}">${items}</sst>`
}

/**
 * Inline-string xlsx files are valid and do not need `xl/sharedStrings.xml`.
 * A few producers, however, can leave shared-string cell references (`t="s"`)
 * while omitting the table. ExcelJS then dereferences `undefined` during load.
 * The original strings are unrecoverable at that point, so inject blank shared
 * string entries and let normal validation report the missing data.
 */
const guardMissingSharedStrings = async (
  zip: JSZip,
  buffer: Buffer,
): Promise<Buffer> => {
  if (zip.file(SHARED_STRINGS_PATH)) return buffer

  let maxSharedStringIndex = -1

  // No size accounting here any more. `assertArchiveWithinBudget` has already
  // bounded every member of this archive, so what this loop can inflate is
  // capped before it starts — and one budget in one place beats two that have
  // to be kept in step.
  for (const entry of Object.values(zip.files)) {
    if (entry.dir || !WORKSHEET_XML_RE.test(entry.name)) continue

    const xml = await entry.async('string')

    for (const [, attributes, index] of xml.matchAll(SHARED_STRING_CELL_RE)) {
      if (!SHARED_STRING_TYPE_RE.test(attributes)) continue
      maxSharedStringIndex = Math.max(maxSharedStringIndex, Number(index))
    }
  }

  if (maxSharedStringIndex < 0) return buffer

  if (maxSharedStringIndex >= MAX_SHARED_STRING_ENTRIES) {
    throw new BadRequestException({
      message:
        'Vinnubókin vísar í of margar strengjafærslur til að hægt sé að lesa hana.',
      errors: [
        {
          sheet: '(workbook)',
          row: null,
          column: null,
          message: `Hæsta strengjavísun er ${maxSharedStringIndex}, hámark er ${
            MAX_SHARED_STRING_ENTRIES - 1
          }.`,
        },
      ],
    })
  }

  zip.file(SHARED_STRINGS_PATH, emptySharedStringsXml(maxSharedStringIndex + 1))
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' })
}

/**
 * Render a structured import error into a single human-readable line with its
 * sheet/row/column location baked in. These strings are thrown as the
 * `message` array so the shared HttpExceptionFilter forwards them as
 * `details`, which the web client surfaces to the user (the structured
 * `errors` array only survives in server logs).
 *
 * ## Why the sheet name is labelled
 *
 * A bare `Starfsmat: …` prefix is ambiguous to the reader: several sheet names
 * are also domain terms that appear inside the messages themselves (Starfsmat,
 * Viðmið, Undirviðmið), so an unlabelled leading word reads as part of the
 * sentence rather than as a location. A page of them is hard to scan for
 * *which sheet do I open*. `Blað:` names the thing explicitly, and separating
 * the location from the message with an en dash keeps one colon per line.
 *
 * "Blað" (not "skjal") because that is the word the messages themselves
 * already use for a sheet — `Nauðsynlegt blað „Starfsmat“ vantar`,
 * `fannst ekki á blaðinu Viðmið` — while the file as a whole is the
 * "vinnubók".
 */
const formatImportError = (e: ImportErrorDto): string => {
  const location = [
    e.row != null ? `röð ${e.row}` : null,
    e.column != null ? `dálkur ${e.column}` : null,
  ]
    .filter(Boolean)
    .join(', ')

  const where = location ? `${e.sheet} (${location})` : e.sheet
  return `Blað: ${where} – ${e.message}`
}

const importErrors = (errors: ErrorBag): BadRequestException => {
  const list = [...errors.list]
  return new BadRequestException({
    // Array `message` → the shared HttpExceptionFilter forwards it verbatim
    // as `details`, so the web client can list every problem for the user.
    message: list.map(formatImportError),
    // Structured form retained for server-side logging / debugging.
    errors: list,
  })
}

export const parseWorkbook = async (
  fileBuffer: Buffer,
): Promise<ParsedReportDto> => {
  let workbook: ExcelJS.Workbook
  // Read from the archive while it is open, checked after the load succeeds:
  // a workbook too corrupt to load has a better error than "wrong version".
  let templateMetadata: TemplateMetadata = NO_TEMPLATE_METADATA
  try {
    const zip = await JSZip.loadAsync(fileBuffer)
    await assertArchiveWithinBudget(zip)
    templateMetadata = await readTemplateMetadata(zip)
    const guardedBuffer = await guardMissingSharedStrings(zip, fileBuffer)
    workbook = await loadWorkbook(guardedBuffer, { definedNames: READ_NAMES })
  } catch (e) {
    // The guard above rejects on purpose, with a message that already says
    // what is wrong. Re-wrapping it would replace that with "is this a valid
    // xlsx file?" — which is both less useful and, for a workbook that is
    // simply too large, untrue. Only genuine load failures get the generic
    // message; `errors` does not reach the client, so the headline is the
    // only part the user reads.
    if (e instanceof ArchiveTooLargeError) throw workbookTooLarge()
    if (e instanceof WorkbookLimitError) throw workbookOverLimit(e.limit)
    if (e instanceof BadRequestException) throw e

    throw new BadRequestException({
      message: 'Ekki tókst að lesa vinnubókina — er þetta gild xlsx skrá?',
      errors: [
        {
          sheet: '(workbook)',
          row: null,
          column: null,
          message:
            e instanceof Error
              ? shorten(e.message)
              : 'Óþekkt villa við lestur xlsx',
        },
      ],
    })
  }

  return parseLoadedWorkbook(workbook, templateMetadata)
}

/**
 * The value-level half of `parseWorkbook`: everything from the version gate
 * down, against a workbook that is already parsed.
 *
 * Split out because the byte half is expensive and most of what the parser spec
 * asserts has nothing to do with bytes — see the note on `freshTemplate` in
 * `workbook.parser.spec.ts`. `parseWorkbook` remains the only entrypoint the
 * application uses.
 *
 * `templateMetadata` is a parameter rather than something this function derives
 * because it cannot: `CUSTOM_PROPERTIES` and `CORE_PROPERTIES` live in the
 * archive, which is gone by the time a workbook exists. Callers holding only a
 * workbook pass `NO_TEMPLATE_METADATA` and let the three sheet-level sources
 * decide.
 */
export const parseLoadedWorkbook = (
  workbook: ExcelJS.Workbook,
  templateMetadata: TemplateMetadata,
): ParsedReportDto => {
  const errors = new ErrorBag()

  // ⚠️ VERSION FIRST — before the layout check, and long before any row is
  // read. Template 2.0 reassigned Launagögn L, N and O without moving them, so
  // a 1.x workbook parses to completion and yields wrong pay figures rather
  // than failing. This is the only check that can name the migration, and
  // three of its four sources do not depend on the headers being intact. See
  // `template-version.assert.ts` for the source chain, and for why 1.x is
  // rejected rather than supported.
  //
  // The workbook is passed in because two of those sources are cells — the
  // visible version mirror on Leiðbeiningar and Launagögn's column bands —
  // which are what a workbook re-saved by an editor that discards custom
  // document properties still carries.
  const outdatedTemplate = checkTemplateVersion(templateMetadata, workbook)
  if (outdatedTemplate) {
    // `message` and `errors` deliberately do NOT run parallel here, unlike the
    // per-cell throws below. `message` becomes `ApiErrorDto.details`, which the
    // island.is portal renders as a bulleted list once it has more than one
    // entry — and these are migration steps, so a list is what they should be.
    // `errors` stays a single ImportErrorDto because this is one problem with
    // the workbook, not five, and that array is the structured per-location
    // list. Splitting it would invent four locations that do not exist.
    const error: ImportErrorDto = {
      sheet: SHEETS.EMPLOYEES,
      row: null,
      column: null,
      message: outdatedTemplate.join(' '),
    }
    throw new BadRequestException({
      message: outdatedTemplate,
      errors: [error],
    })
  }

  // ⚠️ Layout SECOND, and bail on mismatch. Every parser below reads by
  // hard-coded column letter, so against an older template they would each
  // report their own per-row failures — describing the submitter's data rather
  // than the stale sheet that caused it. One accurate error beats a page of
  // misleading ones.
  if (!assertWorkbookLayout(workbook, errors)) throw importErrors(errors)

  // `sheetOrder` carries the sub-criteria in Undirviðmið ROW order — the order
  // the classification matrices lay their columns out in, which the criterion
  // tree does not preserve. See `SubCriteriaSheetOrder`.
  const { criteria, sheetOrder } = parseCriteriaTree(workbook, errors)
  const { employees, roles } = parseEmployees(workbook, errors)
  const report: ParsedReportDto = { criteria, roles, employees }

  // Before the matrices: a report over a limit is refused whatever they hold.
  if (!validateCapacity(report, errors)) throw importErrors(errors)

  parseRoleClassifications(workbook, sheetOrder, roles, errors)
  parseEmployeeClassifications(workbook, sheetOrder, employees, errors)

  // Semantic pass runs AFTER parse so it can rely on the tree being
  // structurally sound (no rogue types, no out-of-range step orders). It
  // shares the same error bag, so the client sees parse + semantic problems
  // in a single response.
  validateSemantics(report, errors)

  if (errors.hasErrors) throw importErrors(errors)

  return report
}
