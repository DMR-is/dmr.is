import { plainToInstance } from 'class-transformer'
import { validateSync, ValidationError } from 'class-validator'

import { CompanyEmailCandidatesQueryDto } from './company-email-candidates.dto'
import { MAX_COMPANY_IDS } from './send-company-email.dto'

/**
 * The request's bounds, run through the validator the API applies. The
 * either/or rule between `filter` and `companyIds` is the service's, and
 * pinned in its spec.
 */
const flatten = (errors: ValidationError[]): string[] =>
  errors.flatMap((e) => [
    ...Object.values(e.constraints ?? {}),
    ...flatten(e.children ?? []),
  ])

const errorsFor = (payload: Record<string, unknown>): string[] =>
  flatten(
    validateSync(plainToInstance(CompanyEmailCandidatesQueryDto, payload), {
      whitelist: true,
      forbidNonWhitelisted: true,
    }),
  )

const uuid = (n: number) =>
  `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`

describe('CompanyEmailCandidatesQueryDto', () => {
  it('accepts company ids up to the cap', () => {
    expect(
      errorsFor({
        companyIds: Array.from({ length: MAX_COMPANY_IDS }, (_, i) => uuid(i)),
      }),
    ).toEqual([])
  })

  it('refuses more company ids than the cap', () => {
    expect(
      errorsFor({
        companyIds: Array.from({ length: MAX_COMPANY_IDS + 1 }, (_, i) =>
          uuid(i),
        ),
      }),
    ).not.toEqual([])
  })

  it('refuses a company id that is not a UUID', () => {
    expect(errorsFor({ companyIds: ['not-a-uuid'] })).not.toEqual([])
  })

  it('accepts a register filter and validates it as the list does', () => {
    expect(errorsFor({ filter: { q: 'jafnréttiss' } })).toEqual([])
    expect(errorsFor({ filter: { unknownField: 1 } })).not.toEqual([])
  })

  it("accepts an empty body: the either/or rule is the service's", () => {
    expect(errorsFor({})).toEqual([])
  })
})
