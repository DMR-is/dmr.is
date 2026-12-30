import { plainToInstance } from 'class-transformer'
import { validateSync } from 'class-validator'

import { BadRequestException } from '@nestjs/common'

import { AdminSalaryReportDto } from '../../admin-report/dto/admin-salary-report.dto'
import {
  EditOutlierGroupDto,
  EditOutliersDto,
} from '../../application/dto/edit-outliers.dto'
import { SubmitSalaryReportDto } from '../../application/dto/submit-salary-report.dto'
import { MAX_OUTLIER_GROUPS, MAX_OUTLIER_TEXT_LENGTH } from '../../constants'
import { MAX_TITLE_LENGTH } from '../../report-excel/workbook.schema'
import {
  CreateReportDto,
  CreateReportOutlierGroupDto,
} from './create-report.dto'

const group = {
  reason: 'r',
  action: 'a',
  signatureName: 'n',
  signatureRole: 'h',
  remedyDate: '2027-03-01',
  employeeOrdinals: [1],
}

describe.each([
  ['CreateReportOutlierGroupDto', CreateReportOutlierGroupDto],
  ['EditOutlierGroupDto', EditOutlierGroupDto],
])('text lengths of %s', (_name, dto) => {
  const invalid = (overrides: object) =>
    validateSync(
      plainToInstance<object, object>(dto, { ...group, ...overrides }),
    ).map((error) => error.property)

  it.each([
    ['name', MAX_TITLE_LENGTH],
    ['reason', MAX_OUTLIER_TEXT_LENGTH],
    ['action', MAX_OUTLIER_TEXT_LENGTH],
    ['signatureName', MAX_TITLE_LENGTH],
    ['signatureRole', MAX_TITLE_LENGTH],
  ])('allows a full %s and no longer', (field, max) => {
    expect(invalid({ [field]: 'x'.repeat(max) })).toEqual([])
    expect(invalid({ [field]: 'x'.repeat(max + 1) })).toEqual([field])
  })
})

describe.each([
  ['CreateReportDto', CreateReportDto, 'outlierGroups'],
  ['SubmitSalaryReportDto', SubmitSalaryReportDto, 'outlierGroups'],
  ['AdminSalaryReportDto', AdminSalaryReportDto, 'outlierGroups'],
  ['EditOutliersDto', EditOutliersDto, 'groups'],
])('number of groups on %s', (_name, dto, field) => {
  const withGroups = (length: number) =>
    plainToInstance<object, object>(dto, {
      [field]: Array.from({ length }, () => group),
    })

  it('allows a full list and no more', () => {
    // The rest of the payload is left out: only the errors on the list matter.
    expect(
      validateSync(withGroups(MAX_OUTLIER_GROUPS)).some(
        (e) => e.property === field,
      ),
    ).toBe(false)
    expect(() => withGroups(MAX_OUTLIER_GROUPS + 1)).toThrow(
      BadRequestException,
    )
  })
})
