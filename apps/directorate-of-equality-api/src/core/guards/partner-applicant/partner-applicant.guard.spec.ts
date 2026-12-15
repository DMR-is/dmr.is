import { ForbiddenException, UnauthorizedException } from '@nestjs/common'

import {
  ISLAND_IS_APPLICATION_SCOPE,
  MY_PAGES_SCOPE,
} from '../token-surface/token-surface'
import {
  PartnerApplicantGuard,
  PartnerApplicantRequest,
} from './partner-applicant.guard'

const logger = {
  debug: jest.fn(),
  info: jest.fn(),
  warn: jest.fn(),
  error: jest.fn(),
}

describe('PartnerApplicantGuard', () => {
  const guard = new PartnerApplicantGuard(logger as never)

  const run = (user: PartnerApplicantRequest['user']) => {
    const request: PartnerApplicantRequest = { user }
    guard.canActivate({
      switchToHttp: () => ({ getRequest: () => request }),
    } as never)
    return request
  }

  it('takes the organisation from the token subject', () => {
    const request = run({
      nationalId: '5555555555',
      name: 'Prófunarfélag ehf.',
      scope: [MY_PAGES_SCOPE],
    } as never)

    expect(request.partnerApplicantContext).toEqual({
      nationalId: '5555555555',
      name: 'Prófunarfélag ehf.',
      submittedByNationalId: '5555555555',
      submittedByName: 'Prófunarfélag ehf.',
    })
  })

  it('records the actor as submitter under procuration', () => {
    const request = run({
      nationalId: '5555555555',
      name: 'Prófunarfélag ehf.',
      scope: [MY_PAGES_SCOPE],
      actor: { nationalId: '1111111111', name: 'Jón Jónsson', scope: [] },
    } as never)

    expect(request.partnerApplicantContext).toMatchObject({
      nationalId: '5555555555',
      name: 'Prófunarfélag ehf.',
      submittedByNationalId: '1111111111',
      submittedByName: 'Jón Jónsson',
    })
  })

  it('refuses a token with no kennitala', () => {
    expect(() => run(undefined)).toThrow(UnauthorizedException)
  })

  // Applying is My Pages' alone; the island.is application channel never does.
  it('refuses an island.is application-system token', () => {
    expect(() =>
      run({
        nationalId: '5555555555',
        name: 'Prófunarfélag ehf.',
        scope: [ISLAND_IS_APPLICATION_SCOPE],
      } as never),
    ).toThrow(ForbiddenException)
  })
})
