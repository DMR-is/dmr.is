import {
  BadGatewayException,
  BadRequestException,
  NotFoundException,
} from '@nestjs/common'

import { PartnerApplicantGuard } from '../../core/guards/partner-applicant/partner-applicant.guard'
import {
  assertIdentityGuarded,
  assertTokenSurface,
  ISLAND_IS_APPLICATION_SCOPE,
  ISLAND_IS_SALARY_APPLICATION_SCOPE,
  MY_PAGES_SCOPE,
} from '../../core/guards/token-surface/token-surface.testing'
import { ApplicationPartnerClientApplicationController } from './application-partner-client-application.controller'

/**
 * A checksum-valid kennitala, computed rather than written out so the source
 * carries no real-looking ID (`disallow-kennitalas`). A first digit of 4–7 is a
 * company's, 0–3 a person's.
 */
const validKennitala = (first8: string): string => {
  const weights = [3, 2, 7, 6, 5, 4, 3, 2]
  const sum = weights.reduce(
    (acc, weight, index) => acc + weight * Number(first8[index]),
    0,
  )
  const check = (11 - (sum % 11)) % 11
  if (check === 10) {
    throw new Error(`no valid check digit for ${first8}`)
  }
  return `${first8}${check}0`
}

const COMPANY_KENNITALA = validKennitala('55010121')
const PERSON_KENNITALA = validKennitala('01010121')

const logger = {
  debug: jest.fn(),
  info: jest.fn(),
  warn: jest.fn(),
  error: jest.fn(),
}

/** A procuration login: the firm is the subject, the person is the actor. */
const APPLICANT = {
  nationalId: '9999999999',
  name: 'Prófunarfélag ehf.',
  submittedByNationalId: '0000000000',
  submittedByName: 'Jóna Jónsdóttir',
}

/**
 * Constructed directly: the subject is that every handler acts for the
 * organisation `PartnerApplicantGuard` read from the token, never for one the
 * body names.
 */
describe('ApplicationPartnerClientApplicationController', () => {
  describe('token surface', () => {
    const methods = ['submit', 'list']

    it.each(methods)('%s runs behind the applicant guard', (method) => {
      expect(() =>
        assertIdentityGuarded(
          ApplicationPartnerClientApplicationController,
          method,
          PartnerApplicantGuard,
        ),
      ).not.toThrow()
    })

    it.each(methods)(
      '%s admits My Pages only and refuses any other token',
      async (method) => {
        await expect(
          assertTokenSurface(
            ApplicationPartnerClientApplicationController,
            method,
            PartnerApplicantGuard,
            {
              accepts: [MY_PAGES_SCOPE],
              refuses: [
                ISLAND_IS_APPLICATION_SCOPE,
                ISLAND_IS_SALARY_APPLICATION_SCOPE,
              ],
            },
          ),
        ).resolves.toBeUndefined()
      },
    )
  })

  /** The full admin record, as the service returns it. */
  const RECORD = {
    id: 'application-1',
    nationalId: '9999999999',
    name: 'Prófunarfélag ehf.',
    payrollSystemName: 'Kjarni',
    submittedByNationalId: '0000000000',
    submittedByName: 'Jóna Jónsdóttir',
    contactEmail: 'laun@example.is',
    status: 'REJECTED',
    createdAt: new Date('2026-12-14T10:00:00.000Z'),
    decidedAt: new Date('2026-12-15T10:00:00.000Z'),
    decidedByUserId: 'admin-1',
    decidedByName: 'Anna Admin',
    rejectionReason: 'Vantar upplýsingar',
    partnerClientId: null,
  }

  /** Exactly what My Pages may see: no personal kennitala, no internal ids. */
  const APPLICANT_VIEW = {
    id: 'application-1',
    name: 'Prófunarfélag ehf.',
    payrollSystemName: 'Kjarni',
    contactEmail: 'laun@example.is',
    status: 'REJECTED',
    createdAt: RECORD.createdAt,
    submittedByName: 'Jóna Jónsdóttir',
    decidedAt: RECORD.decidedAt,
    rejectionReason: 'Vantar upplýsingar',
  }

  let service: { submit: jest.Mock; listOwn: jest.Mock }
  let rsk: { getLegalEntityByNationalId: jest.Mock }
  let controller: ApplicationPartnerClientApplicationController

  beforeEach(() => {
    service = {
      submit: jest.fn().mockResolvedValue(RECORD),
      listOwn: jest.fn().mockResolvedValue([RECORD]),
    }
    rsk = { getLegalEntityByNationalId: jest.fn() }
    controller = new ApplicationPartnerClientApplicationController(
      logger as never,
      service as never,
      rsk as never,
    )
  })

  it('submits for the signed-in organisation, attributed to the person', async () => {
    await controller.submit(APPLICANT, {
      payrollSystemName: 'Kjarni',
      contactEmail: 'laun@example.is',
    })

    expect(service.submit).toHaveBeenCalledWith({
      nationalId: '9999999999',
      name: 'Prófunarfélag ehf.',
      payrollSystemName: 'Kjarni',
      submittedByNationalId: '0000000000',
      submittedByName: 'Jóna Jónsdóttir',
      contactEmail: 'laun@example.is',
    })
    expect(rsk.getLegalEntityByNationalId).not.toHaveBeenCalled()
  })

  it('answers a submission with the applicant view only', async () => {
    const result = await controller.submit(APPLICANT, {
      payrollSystemName: 'Kjarni',
    })

    expect(result).toEqual(APPLICANT_VIEW)
  })

  it('lists only the signed-in organisation’s applications, as applicant views', async () => {
    const result = await controller.list(APPLICANT)

    expect(service.listOwn).toHaveBeenCalledWith('9999999999')
    expect(result).toEqual({ applications: [APPLICANT_VIEW] })
  })

  describe('when the login token carries no organisation name', () => {
    const NAMELESS = { ...APPLICANT, nationalId: COMPANY_KENNITALA, name: '' }

    it('takes the name from the company registry for the token’s kennitala', async () => {
      rsk.getLegalEntityByNationalId.mockResolvedValue({
        name: 'Prófunarfélag ehf. (RSK)',
      })

      await controller.submit(NAMELESS, { payrollSystemName: 'Kjarni' })

      expect(rsk.getLegalEntityByNationalId).toHaveBeenCalledWith(
        COMPANY_KENNITALA,
      )
      expect(service.submit).toHaveBeenCalledWith(
        expect.objectContaining({ name: 'Prófunarfélag ehf. (RSK)' }),
      )
    })

    it('refuses a kennitala the registry does not know as not a company', async () => {
      rsk.getLegalEntityByNationalId.mockRejectedValue(new NotFoundException())

      const error = await controller
        .submit(NAMELESS, { payrollSystemName: 'Kjarni' })
        .catch((e) => e)

      expect(error).toBeInstanceOf(BadRequestException)
      expect(error.getResponse()).toMatchObject({
        translatedMessage: expect.any(String),
      })
      expect(service.submit).not.toHaveBeenCalled()
    })

    it('never sends a personal kennitala to the registry', async () => {
      const error = await controller
        .submit(
          { ...NAMELESS, nationalId: PERSON_KENNITALA },
          { payrollSystemName: 'Kjarni' },
        )
        .catch((e) => e)

      expect(error).toBeInstanceOf(BadRequestException)
      expect(error.getResponse()).toMatchObject({
        translatedMessage: expect.any(String),
      })
      expect(rsk.getLegalEntityByNationalId).not.toHaveBeenCalled()
      expect(service.submit).not.toHaveBeenCalled()
    })

    it('answers a registry outage with a fixed 502, keeping upstream detail out', async () => {
      const upstream =
        'RSK company registry legal entity lookup failed: upstream-diagnostic-xyz'
      rsk.getLegalEntityByNationalId.mockRejectedValue(
        new BadGatewayException(upstream),
      )

      const error = await controller
        .submit(NAMELESS, { payrollSystemName: 'Kjarni' })
        .catch((e) => e)

      expect(error).toBeInstanceOf(BadGatewayException)
      // The response carries only the fixed message.
      expect(JSON.stringify(error.getResponse())).not.toContain(
        'upstream-diagnostic-xyz',
      )
      expect(error.getResponse()).toMatchObject({
        translatedMessage: expect.any(String),
      })
      // Kept for the server log instead.
      expect(logger.warn).toHaveBeenCalledWith(
        expect.any(String),
        expect.objectContaining({ error: upstream }),
      )
      expect(service.submit).not.toHaveBeenCalled()
    })

    it('treats a non-HTTP registry failure the same way', async () => {
      rsk.getLegalEntityByNationalId.mockRejectedValue(
        new TypeError('fetch failed'),
      )

      await expect(
        controller.submit(NAMELESS, { payrollSystemName: 'Kjarni' }),
      ).rejects.toBeInstanceOf(BadGatewayException)
      expect(service.submit).not.toHaveBeenCalled()
    })
  })
})
