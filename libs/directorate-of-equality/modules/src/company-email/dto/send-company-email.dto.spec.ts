import { plainToInstance } from 'class-transformer'
import { validateSync, ValidationError } from 'class-validator'

import { CompanyEmailChannelEnum } from '../models/company-email.enums'
import { MAX_COMPANY_IDS, SendCompanyEmailDto } from './send-company-email.dto'

/** The send's bounds, through the options `main.ts` gives the global pipe. */
const flatten = (errors: ValidationError[]): string[] =>
  errors.flatMap((e) => [
    ...Object.values(e.constraints ?? {}),
    ...flatten(e.children ?? []),
  ])

const errorsFor = (payload: Record<string, unknown>): string[] =>
  flatten(
    validateSync(plainToInstance(SendCompanyEmailDto, payload), {
      whitelist: true,
    }),
  )

const uuid = (n: number) =>
  `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`

const base = {
  subject: 'Áminning',
  bodyHtml: '<p>Halló</p>',
  channel: CompanyEmailChannelEnum.MAILBOX,
  companyIds: [uuid(1)],
}

describe('SendCompanyEmailDto', () => {
  it('accepts a send naming its channel', () => {
    expect(errorsFor(base)).toEqual([])
    expect(
      errorsFor({ ...base, channel: CompanyEmailChannelEnum.EMAIL }),
    ).toEqual([])
  })

  it('requires the channel: the admin chooses it, the server never does', () => {
    const { channel: _channel, ...withoutChannel } = base
    expect(errorsFor(withoutChannel)).not.toEqual([])
    expect(errorsFor({ ...base, channel: 'FAX' })).not.toEqual([])
  })

  it('caps the companies at MAX_COMPANY_IDS', () => {
    const ids = (n: number) => Array.from({ length: n }, (_, i) => uuid(i))
    expect(errorsFor({ ...base, companyIds: ids(MAX_COMPANY_IDS) })).toEqual([])
    expect(
      errorsFor({ ...base, companyIds: ids(MAX_COMPANY_IDS + 1) }),
    ).not.toEqual([])
  })
})
