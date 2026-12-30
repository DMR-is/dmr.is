/**
 * Opens an uploaded workbook with ExcelJS, keeping only what the importers read.
 *
 * `assertArchiveWithinBudget` limits the inflated size of a workbook. This limits
 * its sheets, rows, merged cells, named cells and text lengths.
 *
 * ## Where the limits are applied
 *
 * `load` runs in two steps. It parses every part of the archive into a plain
 * model, then calls its own `reconcile` on that model and builds the workbook
 * from the result. The limits wrap `reconcile`, so they read the values ExcelJS
 * parsed. Reading the XML separately would need a second parser that agrees with
 * ExcelJS on every encoding detail.
 *
 * `reconcile` is not public API. If an ExcelJS upgrade stops calling it,
 * {@link loadWorkbook} throws instead of returning an unchecked workbook.
 */
import ExcelJS from 'exceljs'

/** Excel's own sheet size and largest sheet id. */
const MAX_ROW = 1_048_576
const MAX_COLUMN = 16_384
const MAX_SHEET_ID = 65_534

const MAX_SHEETS = 100

/**
 * Merged areas in the whole workbook, and the cells they cover. The salary report
 * template has about 660 areas covering 1 445 cells.
 */
const MAX_MERGED_AREAS = 5_000
const MAX_MERGED_CELLS = 200_000

/**
 * Cells covered by the defined names an importer asks for. The largest is
 * `EMP_STEP_INPUTS`, which reaches 500 000 when a salary report is extended to
 * 10 000 employees.
 */
const MAX_NAMED_CELLS = 1_000_000

/**
 * Longest text an importer accepts from one cell, and draft sync in one
 * description. The longest text in the salary
 * report template is 733 characters.
 *
 * Longer text is cut to this length and {@link CUT_TEXT_MARKER} is added, so an
 * importer sees one character more than it accepts and refuses the text.
 */
export const MAX_CELL_TEXT_LENGTH = 5_000

/**
 * Ends every text that was cut. Not whitespace, so trimming the text cannot
 * bring it back within the limit, and not a digit, so the text is no number or
 * code either.
 */
const CUT_TEXT_MARKER = '…'

/**
 * What ExcelJS is told to leave out: the parts of a sheet that no importer reads,
 * and rows past Excel's own limit. `maxRows` is missing from its typings.
 */
const LOAD_OPTIONS = {
  ignoreNodes: [
    'cols',
    'conditionalFormatting',
    'dataValidations',
    'drawing',
    'extLst',
    'picture',
    'tableParts',
  ],
  maxRows: MAX_ROW,
}

/** Which limit a workbook broke. */
export enum WorkbookLimitEnum {
  SHEETS = 'SHEETS',
  ROWS = 'ROWS',
  MERGED_CELLS = 'MERGED_CELLS',
  NAMED_RANGES = 'NAMED_RANGES',
}

/**
 * Raised when a workbook declares more than the importers accept.
 *
 * Not an HTTP exception, for the reason given on `ArchiveTooLargeError`: each
 * importer words its own response.
 */
export class WorkbookLimitError extends Error {
  constructor(readonly limit: WorkbookLimitEnum) {
    super(`Workbook exceeds the import limit for ${limit}`)
    this.name = 'WorkbookLimitError'
  }
}

type RichText = { richText: Array<{ text?: string }> }

type CellModel = { value?: unknown; result?: unknown }

type SheetModel = {
  sheetNo: string
  rows?: Array<{ cells?: Array<CellModel | null> } | null> | null
  mergeCells?: Array<string> | null
}

type StylesModel = {
  index?: { numFmt: Record<string, string> }
  getStyleModel(id: number): { numFmt?: string } | null
}

/** The parts of ExcelJS's parsed model used here. */
type ParsedModel = {
  sheets?: Array<{ id: number }>
  worksheets: Array<SheetModel>
  worksheetRels: Record<string, Array<{ Type?: string }> | undefined>
  definedNames?: Array<{ name: string; ranges: Array<string> }>
  sharedStrings?: { model: { values: Array<unknown> } }
  styles?: StylesModel
  media: Array<unknown>
  mediaIndex: Record<string, unknown>
  drawings: Record<string, unknown>
  drawingRels: Record<string, unknown>
  tables: Record<string, unknown>
  themes: Record<string, unknown>
}

type XlsxInternals = {
  reconcile(model: ParsedModel, options: unknown): void
}

/**
 * `A1` or `A1:B2`, with an optional sheet name in front. Matches the two forms
 * ExcelJS splits a sheet name off with, so both read the same one.
 */
const RANGE_PATTERN =
  /^(?:(?:'((?:[^']|'')*)'|([^'^ !]*))!)?\$?([A-Z]{1,3})\$?(\d{1,10})(?::\$?([A-Z]{1,3})\$?(\d{1,10}))?$/

type DeclaredRange = { sheetName: string | undefined; cells: number }

const columnNumber = (letters: string): number =>
  [...letters].reduce((n, letter) => n * 26 + letter.charCodeAt(0) - 64, 0)

/** Returns null for anything that is not a cell or a rectangle of cells. */
const readRange = (
  reference: string,
  limit: WorkbookLimitEnum,
): DeclaredRange | null => {
  const match = RANGE_PATTERN.exec(reference)
  if (!match) return null

  const [, quotedSheet, plainSheet, fromColumn, fromRow, toColumn, toRow] =
    match
  const columns = [fromColumn, toColumn ?? fromColumn].map(columnNumber)
  const rows = [fromRow, toRow ?? fromRow].map(Number)
  if (Math.max(...rows) > MAX_ROW || Math.max(...columns) > MAX_COLUMN) {
    throw new WorkbookLimitError(limit)
  }

  return {
    sheetName: quotedSheet || plainSheet,
    cells:
      (Math.abs(rows[1] - rows[0]) + 1) *
      (Math.abs(columns[1] - columns[0]) + 1),
  }
}

const assertSheetsWithinLimits = (model: ParsedModel): void => {
  const sheets = model.sheets ?? []
  if (sheets.length > MAX_SHEETS || model.worksheets.length > MAX_SHEETS) {
    throw new WorkbookLimitError(WorkbookLimitEnum.SHEETS)
  }
  if (sheets.some((sheet) => sheet.id > MAX_SHEET_ID)) {
    throw new Error('Sheet id is out of range')
  }

  const rows = model.worksheets.reduce(
    (total, sheet) => total + (sheet.rows?.length ?? 0),
    0,
  )
  if (rows > MAX_ROW) throw new WorkbookLimitError(WorkbookLimitEnum.ROWS)
}

const assertMergesWithinLimits = (model: ParsedModel): void => {
  const merges = model.worksheets.flatMap((sheet) => sheet.mergeCells ?? [])
  if (merges.length > MAX_MERGED_AREAS) {
    throw new WorkbookLimitError(WorkbookLimitEnum.MERGED_CELLS)
  }

  let cells = 0
  for (const merge of merges) {
    const range = readRange(merge, WorkbookLimitEnum.MERGED_CELLS)
    if (!range) throw new Error('Merged area is not a range of cells')
    cells += range.cells
  }
  if (cells > MAX_MERGED_CELLS) {
    throw new WorkbookLimitError(WorkbookLimitEnum.MERGED_CELLS)
  }
}

/**
 * Keep the defined names the importer reads. Workbooks carry others, such as
 * filters and print areas, that can cover whole columns for good reasons. A
 * range on a sheet that ExcelJS cannot look up by name is left out.
 */
const keepReadableNames = (
  model: ParsedModel,
  names: ReadonlyArray<string>,
): void => {
  let cells = 0
  model.definedNames = (model.definedNames ?? [])
    .filter(({ name }) => names.includes(name))
    .map((definedName) => ({
      ...definedName,
      ranges: definedName.ranges.filter((reference) => {
        const range = readRange(reference, WorkbookLimitEnum.NAMED_RANGES)
        if (!range || String(range.sheetName) in Object.prototype) return false
        cells += range.cells
        return true
      }),
    }))
  if (cells > MAX_NAMED_CELLS) {
    throw new WorkbookLimitError(WorkbookLimitEnum.NAMED_RANGES)
  }
}

const shortenText = (text: string): string => {
  const trimmed = text.trim()
  return trimmed.length > MAX_CELL_TEXT_LENGTH
    ? trimmed.slice(0, MAX_CELL_TEXT_LENGTH) + CUT_TEXT_MARKER
    : trimmed
}

/**
 * Trim and cut a text value. Rich text becomes one run and stays rich text,
 * because the cell readers treat it differently from a plain string.
 */
const shortenValue = (value: unknown): unknown => {
  if (typeof value === 'string') return shortenText(value)
  if (typeof value === 'object' && value !== null && 'richText' in value) {
    const { richText } = value as RichText
    if (!Array.isArray(richText)) return value
    const text = richText.map((run) => run.text ?? '').join('')
    return { richText: [{ text: shortenText(text) }] }
  }
  return value
}

const shortenTexts = (model: ParsedModel): void => {
  if (model.sharedStrings) {
    const strings = model.sharedStrings.model
    strings.values = strings.values.map(shortenValue)
  }
  for (const sheet of model.worksheets) {
    for (const row of sheet.rows ?? []) {
      for (const cell of row?.cells ?? []) {
        if (!cell) continue
        cell.value = shortenValue(cell.value)
        cell.result = shortenValue(cell.result)
      }
    }
  }
}

/** The same test as ExcelJS's `isDateFmt`. */
const isDateFormat = (format: string): boolean => {
  const lastBracket = format.lastIndexOf(']') + 1
  const withoutBrackets =
    format.slice(0, lastBracket).replace(/\[[^\]]*]/g, '') +
    format.slice(lastBracket)
  return /[ymdhMsb]/.test(withoutBrackets.replace(/"[^"]*"/g, ''))
}

/**
 * Reduce each style to whether it formats a date, the only part that changes a
 * cell's value.
 */
const keepDateFormats = (model: ParsedModel): void => {
  const { styles } = model
  if (!styles) return

  // `Object.keys`, because the array of formats is sparse.
  const formats = styles.index?.numFmt ?? {}
  for (const id of Object.keys(formats)) {
    formats[id] = isDateFormat(formats[id]) ? 'yyyy-mm-dd' : '0'
  }
  model.styles = {
    getStyleModel: (id) => {
      const style = styles.getStyleModel(id)
      return style && { numFmt: style.numFmt }
    },
  }
}

/**
 * Drop pictures, tables, comments and themes, which the importers never read. The
 * cells of a table belong to the sheet and stay.
 */
const dropUnreadParts = (model: ParsedModel): void => {
  model.media = []
  model.mediaIndex = {}
  model.drawings = {}
  model.drawingRels = {}
  model.tables = {}
  model.themes = {}
  for (const { sheetNo } of model.worksheets) {
    model.worksheetRels[sheetNo] = model.worksheetRels[sheetNo]?.filter(
      ({ Type }) => !/\/(?:comments|vmlDrawing)$/.test(Type ?? ''),
    )
  }
}

/**
 * Load a workbook, with only the defined names in `definedNames`.
 *
 * Call `assertArchiveWithinBudget` first: this reads the whole archive.
 *
 * @throws {WorkbookLimitError}
 */
export const loadWorkbook = async (
  buffer: Buffer,
  { definedNames }: { definedNames: ReadonlyArray<string> },
): Promise<ExcelJS.Workbook> => {
  const workbook = new ExcelJS.Workbook()
  const xlsx = workbook.xlsx as unknown as XlsxInternals
  const reconcile = xlsx.reconcile
  let checked = false

  xlsx.reconcile = (model, options) => {
    assertSheetsWithinLimits(model)
    assertMergesWithinLimits(model)
    keepReadableNames(model, definedNames)
    shortenTexts(model)
    keepDateFormats(model)
    dropUnreadParts(model)
    checked = true
    reconcile.call(xlsx, model, options)
  }

  // exceljs declares its own `Buffer extends ArrayBuffer` shape that conflicts
  // with Node's `Buffer extends Uint8Array`. The underlying ArrayBuffer slice
  // satisfies both.
  const arrayBuffer = buffer.buffer.slice(
    buffer.byteOffset,
    buffer.byteOffset + buffer.byteLength,
  ) as ArrayBuffer
  await workbook.xlsx.load(arrayBuffer, LOAD_OPTIONS)
  if (!checked) throw new Error('ExcelJS loaded the workbook unchecked')

  return workbook
}
