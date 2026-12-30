import { plainToInstance } from 'class-transformer'
import { validateSync, ValidationError } from 'class-validator'
import { randomUUID } from 'crypto'

import { MAX_OUTLIER_TEXT_LENGTH } from '../../../constants'
import { MAX_CELL_TEXT_LENGTH } from '../../../import-upload/load-workbook'
import {
  MAX_TITLE_LENGTH,
  MAX_TOTAL_SUB_CRITERIA,
} from '../../../report-excel/workbook.schema'
import { MAX_STEP_COMMANDS, MAX_SYNC_COMMANDS } from '../../limits/draft-limits'
import { SyncDraftDto } from './sync-draft.dto'

const flatten = (errors: ValidationError[]): string[] =>
  errors.flatMap((e) => [
    ...Object.keys(e.constraints ?? {}),
    ...flatten(e.children ?? []),
  ])

const errorsFor = (payload: Record<string, unknown>): string[] =>
  flatten(
    validateSync(plainToInstance(SyncDraftDto, payload), {
      whitelist: true,
      forbidNonWhitelisted: true,
    }),
  )

describe('SyncDraftDto bounds', () => {
  it.each([
    ['criteria', MAX_SYNC_COMMANDS],
    ['subCriteria', MAX_SYNC_COMMANDS],
    ['steps', MAX_STEP_COMMANDS],
    ['roles', MAX_SYNC_COMMANDS],
    ['employees', MAX_SYNC_COMMANDS],
    ['outlierGroups', MAX_SYNC_COMMANDS],
  ])('allows a full list of %s and no more', (list, max) => {
    const commands = (length: number) => ({
      [list]: Array.from({ length }, () => ({ method: 'REMOVE' })),
    })

    expect(errorsFor(commands(max))).toEqual([])
    expect(() => errorsFor(commands(max + 1))).toThrow(
      expect.objectContaining({
        response: expect.objectContaining({
          message: [`${list} must contain no more than ${max} elements`],
        }),
      }),
    )
  })

  it.each([
    ['criteria', 'title', MAX_TITLE_LENGTH],
    ['criteria', 'description', MAX_CELL_TEXT_LENGTH],
    ['subCriteria', 'title', MAX_TITLE_LENGTH],
    ['subCriteria', 'description', MAX_CELL_TEXT_LENGTH],
    ['steps', 'description', MAX_CELL_TEXT_LENGTH],
    ['roles', 'title', MAX_TITLE_LENGTH],
    ['employees', 'field', MAX_TITLE_LENGTH],
    ['employees', 'department', MAX_TITLE_LENGTH],
    ['outlierGroups', 'name', MAX_TITLE_LENGTH],
    ['outlierGroups', 'reason', MAX_OUTLIER_TEXT_LENGTH],
    ['outlierGroups', 'action', MAX_OUTLIER_TEXT_LENGTH],
    ['outlierGroups', 'signatureName', MAX_TITLE_LENGTH],
    ['outlierGroups', 'signatureRole', MAX_TITLE_LENGTH],
  ])('allows %s.%s of full length and no longer', (list, field, max) => {
    const text = (length: number) => ({
      [list]: [{ method: 'UPDATE', data: { [field]: 'x'.repeat(length) } }],
    })

    expect(errorsFor(text(max))).toEqual([])
    expect(errorsFor(text(max + 1))).toEqual(['maxLength'])
  })

  it.each(['roles', 'employees'])('caps the step ids on %s', (list) => {
    const stepIds = (length: number) => ({
      [list]: [
        {
          method: 'UPDATE',
          data: { stepIds: Array.from({ length }, () => randomUUID()) },
        },
      ],
    })

    expect(errorsFor(stepIds(MAX_TOTAL_SUB_CRITERIA))).toEqual([])
    expect(errorsFor(stepIds(MAX_TOTAL_SUB_CRITERIA + 1))).toEqual([
      'arrayMaxSize',
    ])
  })
})
