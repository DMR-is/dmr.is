import { plainToInstance } from 'class-transformer'
import { validateSync } from 'class-validator'

import {
  MAX_COMPANY_FIELD_LENGTH,
  SubmitReportCompanyDto,
} from './submit-report-company.dto'

const COMPANY = {
  name: 'Acme ehf.',
  address: 'Laugavegur 1',
  city: 'Reykjavík',
  postcode: '101',
  isatCategory: '62.01.0',
}

const invalidFields = (overrides: Partial<typeof COMPANY>): string[] =>
  validateSync(
    plainToInstance(SubmitReportCompanyDto, { ...COMPANY, ...overrides }),
  ).map((error) => error.property)

describe('SubmitReportCompanyDto', () => {
  it.each(Object.keys(COMPANY))('limits the length of %s', (field) => {
    const atLimit = 'a'.repeat(MAX_COMPANY_FIELD_LENGTH)

    expect(invalidFields({ [field]: atLimit })).toEqual([])
    expect(invalidFields({ [field]: `${atLimit}a` })).toEqual([field])
  })
})
