import { plainToInstance } from 'class-transformer'
import { validateSync } from 'class-validator'

import { CreatePartnerClientApplicationDto } from './create-partner-client-application.dto'

const errorsFor = (body: Record<string, unknown>) => {
  const dto = plainToInstance(CreatePartnerClientApplicationDto, body)
  return {
    dto,
    errors: validateSync(dto, {
      whitelist: true,
      forbidNonWhitelisted: true,
    }).map((e) => e.property),
  }
}

describe('CreatePartnerClientApplicationDto', () => {
  it('accepts an application without a contact email', () => {
    expect(errorsFor({ payrollSystemName: 'Kjarni' }).errors).toEqual([])
  })

  it('accepts a contact email and trims it', () => {
    const { dto, errors } = errorsFor({
      payrollSystemName: 'Kjarni',
      contactEmail: '  laun@example.is ',
    })

    expect(errors).toEqual([])
    expect(dto.contactEmail).toBe('laun@example.is')
  })

  it('reads a blank contact email as none given', () => {
    const { dto, errors } = errorsFor({
      payrollSystemName: 'Kjarni',
      contactEmail: '   ',
    })

    expect(errors).toEqual([])
    expect(dto.contactEmail).toBeUndefined()
  })

  it.each([
    'laun',
    'a@example.is, b@example.is',
    'laun@stofa',
    'jón@example.is',
  ])('refuses %p as a contact email', (contactEmail) => {
    expect(
      errorsFor({ payrollSystemName: 'Kjarni', contactEmail }).errors,
    ).toEqual(['contactEmail'])
  })
})
