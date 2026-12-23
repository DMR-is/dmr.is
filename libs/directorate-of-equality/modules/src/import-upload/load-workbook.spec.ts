import ExcelJS from 'exceljs'
import JSZip from 'jszip'

import { readNumber } from '../report-excel/parser/cell'
import { TEMPLATE_BASE64 } from '../report-excel/template-data'
import {
  loadWorkbook,
  WorkbookLimitEnum,
  WorkbookLimitError,
} from './load-workbook'

// Loading the template is slow when CI runs several projects at once, see
// `workbook.parser.spec.ts`.
jest.setTimeout(20000)

const template = (): Buffer => Buffer.from(TEMPLATE_BASE64, 'base64')

const write = async (workbook: ExcelJS.Workbook): Promise<Buffer> =>
  Buffer.from((await workbook.xlsx.writeBuffer()) as unknown as ArrayBuffer)

/** Write `workbook`, then replace `from` with `to` in one part of the archive. */
const writePatched = async (
  workbook: ExcelJS.Workbook,
  part: string,
  from: string,
  to: string,
): Promise<Buffer> => {
  const zip = await JSZip.loadAsync(await write(workbook))
  const xml = await zip.file(part)?.async('string')
  if (!xml?.includes(from)) throw new Error(`${part} has no ${from}`)
  zip.file(part, xml.replace(from, to))
  return zip.generateAsync({ type: 'nodebuffer' })
}

/** Every cell value in the workbook, by sheet and address. */
const cellValues = (workbook: ExcelJS.Workbook): Record<string, unknown> => {
  const values: Record<string, unknown> = {}
  workbook.eachSheet((sheet) =>
    sheet.eachRow((row) =>
      row.eachCell(({ address, value }) => {
        // The load trims text, as every reader of a cell does.
        values[`${sheet.name}!${address}`] =
          typeof value === 'string' ? value.trim() : value
      }),
    ),
  )
  return values
}

describe('loadWorkbook', () => {
  it('reads the same cell values from the salary report template as ExcelJS', async () => {
    const buffer = template()
    const expected = new ExcelJS.Workbook()
    await expected.xlsx.load(buffer as unknown as ExcelJS.Buffer)

    const actual = await loadWorkbook(buffer, { definedNames: [] })

    expect(cellValues(actual)).toEqual(cellValues(expected))
  })

  it('keeps only the defined names it is asked for', async () => {
    const workbook = await loadWorkbook(template(), {
      definedNames: ['SUB_PARENT'],
    })

    expect(workbook.definedNames.model).toEqual([
      { name: 'SUB_PARENT', ranges: ["'Undirviðmið'!$B$6:$B$205"] },
    ])
  })

  it('reads dates, numbers and rich text by their format', async () => {
    const source = new ExcelJS.Workbook()
    const sheet = source.addWorksheet('Gögn')
    sheet.getCell('A1').value = new Date('2024-02-29')
    sheet.getCell('A1').numFmt = '[$-40F]d. mmmm yyyy'
    sheet.getCell('A2').value = 45000
    sheet.getCell('A2').numFmt = '#,##0 "kr. í desember"'
    sheet.getCell('A3').value = {
      richText: [{ text: 'Feitt', font: { bold: true } }, { text: ' og ekki' }],
    }

    const workbook = await loadWorkbook(await write(source), {
      definedNames: [],
    })

    const [loaded] = workbook.worksheets
    expect(loaded.getCell('A1').value).toEqual(new Date('2024-02-29'))
    expect(loaded.getCell('A2').value).toBe(45000)
    expect(loaded.getCell('A3').value).toEqual({
      richText: [{ text: 'Feitt og ekki' }],
    })
  })

  it('reads a workbook with validation and formatting on whole columns', async () => {
    const source = new ExcelJS.Workbook()
    const sheet = source.addWorksheet('Gögn')
    sheet.addRow(['a', 'b'])
    sheet.addConditionalFormatting({
      ref: 'A:XFD',
      rules: [
        { type: 'expression', priority: 1, formulae: ['A1=1'], style: {} },
      ],
    })
    sheet.getColumn(16_384).width = 12
    ;(
      sheet as unknown as {
        dataValidations: { add(range: string, rule: unknown): void }
      }
    ).dataValidations.add('A2:E1048576', { type: 'whole', formulae: [1, 9] })

    const workbook = await loadWorkbook(await write(source), {
      definedNames: [],
    })

    expect(workbook.worksheets[0].getRow(1).values).toEqual([
      undefined,
      'a',
      'b',
    ])
  })

  it('reads a workbook that holds a table with a styled column', async () => {
    const source = new ExcelJS.Workbook()
    const column = { name: 'Nafn', style: { font: { bold: true } } }
    source.addWorksheet('Gögn').addTable({
      name: 'Tafla',
      ref: 'A1',
      columns: [column],
      rows: [['Fyrsta']],
    })

    const workbook = await loadWorkbook(await write(source), {
      definedNames: [],
    })

    expect(workbook.worksheets[0].getCell('A2').value).toBe('Fyrsta')
  })

  it('keeps merged cells', async () => {
    const source = new ExcelJS.Workbook()
    const sheet = source.addWorksheet('Gögn')
    sheet.getCell('A1').value = 'Fyrirsögn'
    sheet.mergeCells('A1:C1')

    const workbook = await loadWorkbook(await write(source), {
      definedNames: [],
    })

    expect(workbook.worksheets[0].getCell('C1').value).toBe('Fyrirsögn')
  })

  it('cuts long text so that it stays too long once trimmed', async () => {
    const kept = 'a'.repeat(5_000)
    const source = new ExcelJS.Workbook()
    const sheet = source.addWorksheet('Gögn')
    sheet.getCell('A1').value = `${kept} meiri texti`
    sheet.getCell('A2').value = `${kept}\nmeiri texti`
    sheet.getCell('A3').value = { richText: [{ text: `${kept} meiri` }] }
    sheet.getCell('A4').value = `12${' '.repeat(5_000)}x`
    sheet.getCell('A5').value = ` ${kept} `

    const workbook = await loadWorkbook(await write(source), {
      definedNames: [],
    })

    const [loaded] = workbook.worksheets
    expect(loaded.getCell('A1').value).toBe(`${kept}…`)
    expect(loaded.getCell('A2').value).toBe(`${kept}…`)
    expect(loaded.getCell('A3').value).toEqual({
      richText: [{ text: `${kept}…` }],
    })
    // Cut on a space, a number would otherwise read as 12.
    expect(readNumber(loaded.getCell('A4'))).toBeNull()
    expect(loaded.getCell('A5').value).toBe(kept)
  })

  it('refuses a workbook with more than 100 sheets', async () => {
    const source = new ExcelJS.Workbook()
    for (let i = 1; i <= 101; i++) source.addWorksheet(`Blað ${i}`)

    const load = loadWorkbook(await write(source), { definedNames: [] })

    await expect(load).rejects.toEqual(
      new WorkbookLimitError(WorkbookLimitEnum.SHEETS),
    )
    await expect(load).rejects.toHaveProperty('limit', 'SHEETS')
  })

  it('refuses a workbook with more than 5 000 merged areas', async () => {
    const source = new ExcelJS.Workbook()
    const sheet = source.addWorksheet('Gögn')
    for (let row = 1; row <= 5_001; row++) sheet.mergeCells(`A${row}:B${row}`)

    const load = loadWorkbook(await write(source), { definedNames: [] })

    await expect(load).rejects.toHaveProperty('limit', 'MERGED_CELLS')
  })

  it('refuses merged areas that cover more than 200 000 cells', async () => {
    const source = new ExcelJS.Workbook()
    source.addWorksheet('Gögn').mergeCells('A1:B1')
    const buffer = await writePatched(
      source,
      'xl/worksheets/sheet1.xml',
      '<mergeCell ref="A1:B1"/>',
      '<mergeCell ref="A1:Z10000"/>',
    )

    const load = loadWorkbook(buffer, { definedNames: [] })

    await expect(load).rejects.toHaveProperty('limit', 'MERGED_CELLS')
  })

  it('refuses named ranges that cover more than 1 000 000 cells', async () => {
    const source = new ExcelJS.Workbook()
    source.addWorksheet('Gögn').getCell('A1').value = 1
    source.definedNames.add("'Gögn'!$A$1", 'STORT')
    const buffer = await writePatched(
      source,
      'xl/workbook.xml',
      '&apos;Gögn&apos;!$A$1<',
      '&apos;Gögn&apos;!$A$1:$Z$40000<',
    )

    const load = loadWorkbook(buffer, { definedNames: ['STORT'] })

    await expect(load).rejects.toHaveProperty('limit', 'NAMED_RANGES')
  })

  it('ignores a large range under a name no importer reads', async () => {
    const source = new ExcelJS.Workbook()
    source.addWorksheet('Gögn').getCell('A1').value = 1
    source.definedNames.add("'Gögn'!$A$1", 'Prentsvæði')
    const buffer = await writePatched(
      source,
      'xl/workbook.xml',
      '&apos;Gögn&apos;!$A$1<',
      '&apos;Gögn&apos;!$A$1:$Z$40000<',
    )

    const workbook = await loadWorkbook(buffer, { definedNames: ['STORT'] })

    expect(workbook.definedNames.model).toEqual([])
  })
})
