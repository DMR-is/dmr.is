import { createNamespace, getNamespace } from 'cls-hooked'
import { UniqueConstraintError } from 'sequelize'

import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common'

import { CLS_NAMESPACE } from '@dmr.is/constants'

import { validKennitala } from '../company/utils/valid-kennitala.testing'
import { PartnerClientApplicationStatusEnum } from './models/partner-client-application.enums'
import { PartnerClientApplicationService } from './partner-client-application.service'

const ADMIN_ID = '22222222-2222-2222-2222-222222222222'
const APPLICATION_ID = '44444444-4444-4444-4444-444444444444'
const CLIENT_ID = '33333333-3333-3333-3333-333333333333'
const FIRM_NATIONAL_ID = validKennitala('55010121')
const PERSON_NATIONAL_ID = validKennitala('01010121')
const ACTOR_NATIONAL_ID = PERSON_NATIONAL_ID

const mockLogger = {
  debug: jest.fn(),
  info: jest.fn(),
  warn: jest.fn(),
  error: jest.fn(),
}

/** Stands in for a persisted row, echoing back what it was built from. */
const rowFrom = (attrs: Record<string, unknown>) => {
  const row: Record<string, unknown> = {
    id: APPLICATION_ID,
    createdAt: new Date('2026-12-14T10:00:00.000Z'),
    status: PartnerClientApplicationStatusEnum.PENDING,
    decidedAt: null,
    decidedByUserId: null,
    rejectionReason: null,
    partnerClientId: null,
    ...attrs,
  }
  row.update = jest.fn().mockImplementation(async (changes) => {
    Object.assign(row, changes)
    return row
  })
  row.fromModel = (decidedByName: string | null = null) => {
    const { update: _u, fromModel: _f, ...rest } = row
    return { ...rest, decidedByName }
  }
  return row
}

describe('PartnerClientApplicationService', () => {
  let service: PartnerClientApplicationService
  let applications: {
    create: jest.Mock
    findAll: jest.Mock
    findOne: jest.Mock
    findByPk: jest.Mock
    update: jest.Mock
  }
  let clients: { findOne: jest.Mock }
  let partnerClientService: { create: jest.Mock }
  let users: { findAll: jest.Mock }
  let transaction: {
    LOCK: { UPDATE: string }
    afterCommit: jest.Mock
  }
  let mailService: { sendPartnerClientApplicationDecision: jest.Mock }
  /** Runs the hooks the code registered on the fake transaction, as a commit would. */
  const commit = async () => {
    for (const [hook] of transaction.afterCommit.mock.calls) hook()
    await flushPromises()
  }
  const flushPromises = () => new Promise((resolve) => setImmediate(resolve))
  let sequelize: { transaction: jest.Mock; query: jest.Mock }

  const LOCK_SQL = 'SELECT pg_advisory_xact_lock(hashtext(:key))'
  const lockedFor = (nationalId: string) =>
    expect.objectContaining({
      replacements: { key: `doe_partner_client:${nationalId}` },
      transaction,
    })

  beforeEach(() => {
    applications = {
      create: jest.fn().mockImplementation(async (attrs) => rowFrom(attrs)),
      findAll: jest.fn().mockResolvedValue([]),
      findOne: jest.fn().mockResolvedValue(null),
      findByPk: jest.fn().mockResolvedValue(null),
      update: jest.fn().mockResolvedValue([1]),
    }
    clients = { findOne: jest.fn().mockResolvedValue(null) }
    partnerClientService = {
      create: jest.fn().mockResolvedValue({ id: CLIENT_ID }),
    }
    users = { findAll: jest.fn().mockResolvedValue([]) }
    transaction = { LOCK: { UPDATE: 'UPDATE' }, afterCommit: jest.fn() }
    mailService = {
      sendPartnerClientApplicationDecision: jest
        .fn()
        .mockResolvedValue({ ok: true }),
    }
    sequelize = {
      transaction: jest
        .fn()
        .mockImplementation(async (_options, fn) => fn(transaction)),
      query: jest.fn().mockResolvedValue([]),
    }

    service = new PartnerClientApplicationService(
      mockLogger as never,
      sequelize as never,
      applications as never,
      clients as never,
      users as never,
      partnerClientService as never,
      mailService as never,
    )
  })

  describe('submit', () => {
    const submit = (overrides: Record<string, unknown> = {}) =>
      service.submit({
        nationalId: FIRM_NATIONAL_ID,
        name: 'Prófunarfélag ehf.',
        payrollSystemName: 'Kjarni',
        submittedByNationalId: ACTOR_NATIONAL_ID,
        submittedByName: 'Jón Jónsson',
        ...overrides,
      })

    it('records the organisation, the payroll system and who submitted', async () => {
      const result = await submit({ payrollSystemName: '  Kjarni  ' })

      expect(applications.create).toHaveBeenCalledWith(
        {
          nationalId: FIRM_NATIONAL_ID,
          name: 'Prófunarfélag ehf.',
          payrollSystemName: 'Kjarni',
          submittedByNationalId: ACTOR_NATIONAL_ID,
          submittedByName: 'Jón Jónsson',
          contactEmail: null,
        },
        { transaction },
      )
      expect(result.status).toBe(PartnerClientApplicationStatusEnum.PENDING)
    })

    it('stores the contact email trimmed, and a blank one as none', async () => {
      await submit({ contactEmail: '  laun@example.is ' })
      expect(applications.create).toHaveBeenLastCalledWith(
        expect.objectContaining({ contactEmail: 'laun@example.is' }),
        { transaction },
      )

      await submit({ contactEmail: '   ' })
      expect(applications.create).toHaveBeenLastCalledWith(
        expect.objectContaining({ contactEmail: null }),
        { transaction },
      )
    })

    it('refuses a contact email that is not one address', async () => {
      await expect(
        submit({ contactEmail: 'a@example.is, b@example.is' }),
      ).rejects.toBeInstanceOf(BadRequestException)
      expect(applications.create).not.toHaveBeenCalled()
    })

    it('refuses a person’s kennitala: only a company may apply', async () => {
      const error = await submit({ nationalId: PERSON_NATIONAL_ID }).catch(
        (e) => e,
      )

      expect(error).toBeInstanceOf(BadRequestException)
      expect(error.getResponse()).toMatchObject({
        translatedMessage: expect.any(String),
      })
      expect(clients.findOne).not.toHaveBeenCalled()
      expect(applications.create).not.toHaveBeenCalled()
    })

    it('refuses a kennitala that fails its checksum', async () => {
      await expect(submit({ nationalId: '5500000000' })).rejects.toBeInstanceOf(
        BadRequestException,
      )
      expect(applications.create).not.toHaveBeenCalled()
    })

    it('rejects a blank payroll system name', async () => {
      await expect(submit({ payrollSystemName: '   ' })).rejects.toBeInstanceOf(
        BadRequestException,
      )
      expect(applications.create).not.toHaveBeenCalled()
    })

    it('rejects a token that carries no organisation name', async () => {
      await expect(submit({ name: '' })).rejects.toBeInstanceOf(
        BadRequestException,
      )
      expect(applications.create).not.toHaveBeenCalled()
    })

    it('refuses an organisation that is already an approved provider', async () => {
      clients.findOne.mockResolvedValue({ id: CLIENT_ID })

      await expect(submit()).rejects.toBeInstanceOf(ConflictException)
      expect(clients.findOne).toHaveBeenCalledWith({
        where: { nationalId: FIRM_NATIONAL_ID, revokedAt: null },
        transaction,
      })
      expect(applications.create).not.toHaveBeenCalled()
    })

    it('refuses a second application while one is waiting', async () => {
      applications.findOne.mockResolvedValue(rowFrom({}))

      await expect(submit()).rejects.toBeInstanceOf(ConflictException)
      expect(applications.create).not.toHaveBeenCalled()
    })

    it('answers a double submit that races past the check with 409', async () => {
      applications.create.mockRejectedValue(new UniqueConstraintError({}))

      await expect(submit()).rejects.toBeInstanceOf(ConflictException)
    })

    // Reapplying after a rejection is held up by the partial unique index
    // (PENDING rows only); this pins that the service asks for nothing wider.
    it('looks only for a pending application before inserting', async () => {
      await submit()

      expect(applications.findOne).toHaveBeenCalledWith({
        where: {
          nationalId: FIRM_NATIONAL_ID,
          status: PartnerClientApplicationStatusEnum.PENDING,
        },
        transaction,
      })
      expect(applications.create).toHaveBeenCalled()
    })

    /**
     * The two reads and the insert are one step per kennitala: an approval
     * committing between them would otherwise leave a pending application
     * beside a live firm. The lock comes before either read.
     */
    it('reads and inserts under the per-kennitala lock', async () => {
      await submit()

      expect(sequelize.query).toHaveBeenCalledWith(
        LOCK_SQL,
        lockedFor(FIRM_NATIONAL_ID),
      )
      const lockedAt = sequelize.query.mock.invocationCallOrder[0]
      expect(lockedAt).toBeLessThan(clients.findOne.mock.invocationCallOrder[0])
      expect(lockedAt).toBeLessThan(
        applications.findOne.mock.invocationCallOrder[0],
      )
    })
  })

  describe('listOwn', () => {
    it('reads only the given organisation’s applications', async () => {
      await service.listOwn(FIRM_NATIONAL_ID)

      expect(applications.findAll).toHaveBeenCalledWith({
        where: { nationalId: FIRM_NATIONAL_ID },
        order: [['created_at', 'DESC']],
      })
    })
  })

  describe('list', () => {
    it('names the deciding reviewer, deactivated or not', async () => {
      applications.findAll.mockResolvedValue([
        rowFrom({
          id: 'a1',
          status: PartnerClientApplicationStatusEnum.REJECTED,
          decidedByUserId: ADMIN_ID,
        }),
        rowFrom({ id: 'a2' }),
      ])
      users.findAll.mockResolvedValue([
        { id: ADMIN_ID, firstName: 'Anna', lastName: 'Admin' },
      ])

      const [decided, pending] = await service.list()

      // No isActive filter: a reviewer deactivated since still decided it.
      expect(users.findAll).toHaveBeenCalledWith({
        where: { id: [ADMIN_ID] },
        attributes: ['id', 'firstName', 'lastName'],
      })
      expect(decided.decidedByName).toBe('Anna Admin')
      expect(pending.decidedByName).toBeNull()
    })

    it('skips the reviewer lookup when nothing is decided', async () => {
      applications.findAll.mockResolvedValue([rowFrom({})])

      await service.list()

      expect(users.findAll).not.toHaveBeenCalled()
    })
  })

  describe('approve', () => {
    const pending = () =>
      rowFrom({
        nationalId: FIRM_NATIONAL_ID,
        name: 'Prófunarfélag ehf.',
        payrollSystemName: 'Kjarni',
      })

    it('creates the firm from the application inside the same transaction', async () => {
      const row = pending()
      applications.findByPk.mockResolvedValue(row)

      const result = await service.approve({
        id: APPLICATION_ID,
        actorUserId: ADMIN_ID,
      })

      expect(sequelize.query).toHaveBeenCalledWith(
        LOCK_SQL,
        lockedFor(FIRM_NATIONAL_ID),
      )
      // The locking read comes after the advisory lock, not before it.
      expect(applications.findByPk).toHaveBeenLastCalledWith(APPLICATION_ID, {
        transaction,
        lock: 'UPDATE',
      })
      expect(sequelize.query.mock.invocationCallOrder[0]).toBeLessThan(
        applications.findByPk.mock.invocationCallOrder[1],
      )
      expect(partnerClientService.create).toHaveBeenCalledWith({
        nationalId: FIRM_NATIONAL_ID,
        name: 'Prófunarfélag ehf.',
        payrollSystemName: 'Kjarni',
        actorUserId: ADMIN_ID,
        transaction,
        fromApplicationId: APPLICATION_ID,
      })
      expect(row.update).toHaveBeenCalledWith(
        expect.objectContaining({
          status: PartnerClientApplicationStatusEnum.APPROVED,
          decidedByUserId: ADMIN_ID,
          partnerClientId: CLIENT_ID,
          decidedAt: expect.any(Date),
        }),
        { transaction },
      )
      expect(result).toMatchObject({
        status: PartnerClientApplicationStatusEnum.APPROVED,
        partnerClientId: CLIENT_ID,
      })
    })

    it('404s an unknown application', async () => {
      await expect(
        service.approve({ id: APPLICATION_ID, actorUserId: ADMIN_ID }),
      ).rejects.toBeInstanceOf(NotFoundException)
      expect(partnerClientService.create).not.toHaveBeenCalled()
    })

    it.each([
      PartnerClientApplicationStatusEnum.APPROVED,
      PartnerClientApplicationStatusEnum.REJECTED,
    ])(
      'refuses an application already %s without touching it',
      async (status) => {
        const row = rowFrom({ status })
        applications.findByPk.mockResolvedValue(row)

        await expect(
          service.approve({ id: APPLICATION_ID, actorUserId: ADMIN_ID }),
        ).rejects.toBeInstanceOf(ConflictException)
        expect(partnerClientService.create).not.toHaveBeenCalled()
        expect(row.update).not.toHaveBeenCalled()
      },
    )

    it('leaves the application pending when the firm cannot be created', async () => {
      const row = pending()
      applications.findByPk.mockResolvedValue(row)
      partnerClientService.create.mockRejectedValue(new ConflictException())

      await expect(
        service.approve({ id: APPLICATION_ID, actorUserId: ADMIN_ID }),
      ).rejects.toBeInstanceOf(ConflictException)
      expect(row.update).not.toHaveBeenCalled()
    })

    it('fails inside the shared transaction when stamping fails after the firm is created', async () => {
      const row = pending()
      ;(row.update as jest.Mock).mockRejectedValue(new Error('stamp failed'))
      applications.findByPk.mockResolvedValue(row)

      await expect(
        service.approve({ id: APPLICATION_ID, actorUserId: ADMIN_ID }),
      ).rejects.toThrow('stamp failed')
      // The firm was written on the same transaction, and the error left the
      // transaction callback, so both roll back together.
      expect(partnerClientService.create).toHaveBeenCalledWith(
        expect.objectContaining({ transaction }),
      )
      expect(row.update).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ transaction }),
      )
    })
  })

  describe('decision email', () => {
    const decided = (attrs: Record<string, unknown>) =>
      rowFrom({
        nationalId: FIRM_NATIONAL_ID,
        name: 'Prófunarfélag ehf.',
        payrollSystemName: 'Kjarni',
        contactEmail: 'laun@example.is',
        ...attrs,
      })

    // The conditional UPDATE in reject, stamping the row the read-back returns.
    const rejectInto = (row: Record<string, unknown>) =>
      applications.update.mockImplementation(async (changes) => {
        Object.assign(row, changes)
        return [1]
      })

    it('emails an approval only once the decision has committed', async () => {
      const row = decided({})
      applications.findByPk.mockResolvedValue(row)

      await service.approve({ id: APPLICATION_ID, actorUserId: ADMIN_ID })
      expect(
        mailService.sendPartnerClientApplicationDecision,
      ).not.toHaveBeenCalled()

      await commit()

      // Read back outside the transaction before announcing anything.
      expect(applications.findByPk).toHaveBeenLastCalledWith(APPLICATION_ID, {
        transaction: null,
      })
      expect(
        mailService.sendPartnerClientApplicationDecision,
      ).toHaveBeenCalledWith('laun@example.is', {
        decision: 'APPROVED',
        organisationName: 'Prófunarfélag ehf.',
      })
    })

    it('sends nothing when the committed row is still pending', async () => {
      // Sequelize runs afterCommit hooks even when the COMMIT fails.
      const row = decided({})
      applications.findByPk.mockResolvedValue(row)

      await service.approve({ id: APPLICATION_ID, actorUserId: ADMIN_ID })
      row.status = PartnerClientApplicationStatusEnum.PENDING
      await commit()

      expect(
        mailService.sendPartnerClientApplicationDecision,
      ).not.toHaveBeenCalled()
    })

    it('sends nothing when the applicant gave no address', async () => {
      applications.findByPk.mockResolvedValue(decided({ contactEmail: null }))

      await service.approve({ id: APPLICATION_ID, actorUserId: ADMIN_ID })
      await commit()

      expect(
        mailService.sendPartnerClientApplicationDecision,
      ).not.toHaveBeenCalled()
    })

    // A failed COMMIT still runs the hook. If another admin's decision has
    // committed by the read-back, that admin's own hook announces it: this one
    // must not announce it a second time.
    it('sends nothing when another admin decided the same way', async () => {
      const row = decided({})
      applications.findByPk.mockResolvedValue(row)

      await service.approve({ id: APPLICATION_ID, actorUserId: ADMIN_ID })
      row.decidedByUserId = 'another-admin'
      await commit()

      expect(
        mailService.sendPartnerClientApplicationDecision,
      ).not.toHaveBeenCalled()
    })

    it('sends nothing when another admin decided the other way', async () => {
      const row = decided({})
      applications.findByPk.mockResolvedValue(row)

      await service.approve({ id: APPLICATION_ID, actorUserId: ADMIN_ID })
      Object.assign(row, {
        status: PartnerClientApplicationStatusEnum.REJECTED,
        decidedByUserId: 'another-admin',
      })
      await commit()

      expect(
        mailService.sendPartnerClientApplicationDecision,
      ).not.toHaveBeenCalled()
    })

    it('sends nothing when the stored decision is a later one by the same admin', async () => {
      const row = decided({})
      applications.findByPk.mockResolvedValue(row)

      await service.approve({ id: APPLICATION_ID, actorUserId: ADMIN_ID })
      row.decidedAt = new Date((row.decidedAt as Date).getTime() + 1000)
      await commit()

      expect(
        mailService.sendPartnerClientApplicationDecision,
      ).not.toHaveBeenCalled()
    })

    it('emails a rejection with its reason', async () => {
      const row = decided({})
      applications.findByPk.mockResolvedValue(row)
      rejectInto(row)

      // No request transaction in a unit test, so the mail goes at once.
      await service.reject({
        id: APPLICATION_ID,
        actorUserId: ADMIN_ID,
        reason: 'Vantar upplýsingar',
      })
      await flushPromises()

      expect(
        mailService.sendPartnerClientApplicationDecision,
      ).toHaveBeenCalledWith('laun@example.is', {
        decision: 'REJECTED',
        organisationName: 'Prófunarfélag ehf.',
        rejectionReason: 'Vantar upplýsingar',
      })
    })

    it('waits for the request transaction before emailing a rejection', async () => {
      const namespace =
        getNamespace(CLS_NAMESPACE) ?? createNamespace(CLS_NAMESPACE)
      const row = decided({})
      applications.findByPk.mockResolvedValue(row)
      rejectInto(row)

      await namespace.runPromise(async () => {
        namespace.set('transaction', transaction)
        await service.reject({ id: APPLICATION_ID, actorUserId: ADMIN_ID })
      })
      await flushPromises()
      expect(
        mailService.sendPartnerClientApplicationDecision,
      ).not.toHaveBeenCalled()

      await commit()

      expect(
        mailService.sendPartnerClientApplicationDecision,
      ).toHaveBeenCalledTimes(1)
    })

    it('logs the application when the mail service reports a failure', async () => {
      const row = decided({})
      applications.findByPk.mockResolvedValue(row)
      rejectInto(row)
      mailService.sendPartnerClientApplicationDecision.mockResolvedValue({
        ok: false,
        error: 'Throttling',
      })

      await service.reject({ id: APPLICATION_ID, actorUserId: ADMIN_ID })
      await flushPromises()

      expect(mockLogger.error).toHaveBeenCalledWith(
        'Could not email partner client application decision',
        expect.objectContaining({
          applicationId: APPLICATION_ID,
          error: 'Throttling',
        }),
      )
    })

    it('keeps the decision when the mail cannot be sent', async () => {
      const row = decided({})
      applications.findByPk.mockResolvedValue(row)
      rejectInto(row)
      mailService.sendPartnerClientApplicationDecision.mockRejectedValue(
        new Error('SES down'),
      )

      await expect(
        service.reject({ id: APPLICATION_ID, actorUserId: ADMIN_ID }),
      ).resolves.toMatchObject({
        status: PartnerClientApplicationStatusEnum.REJECTED,
      })
      await flushPromises()

      expect(mockLogger.error).toHaveBeenCalledWith(
        'Could not email partner client application decision',
        expect.objectContaining({
          applicationId: APPLICATION_ID,
          error: 'SES down',
        }),
      )
    })

    it('sends nothing when a decision is refused', async () => {
      applications.update.mockResolvedValue([0])
      applications.findByPk.mockResolvedValue(
        decided({ status: PartnerClientApplicationStatusEnum.APPROVED }),
      )

      await expect(
        service.reject({ id: APPLICATION_ID, actorUserId: ADMIN_ID }),
      ).rejects.toBeInstanceOf(ConflictException)
      await flushPromises()

      expect(
        mailService.sendPartnerClientApplicationDecision,
      ).not.toHaveBeenCalled()
    })
  })

  describe('reject', () => {
    it('stamps the decision, conditionally on it still being pending', async () => {
      applications.findByPk.mockResolvedValue(
        rowFrom({ status: PartnerClientApplicationStatusEnum.REJECTED }),
      )

      await service.reject({
        id: APPLICATION_ID,
        actorUserId: ADMIN_ID,
        reason: '  Vantar upplýsingar  ',
      })

      expect(applications.update).toHaveBeenCalledWith(
        {
          status: PartnerClientApplicationStatusEnum.REJECTED,
          decidedAt: expect.any(Date),
          decidedByUserId: ADMIN_ID,
          rejectionReason: 'Vantar upplýsingar',
        },
        {
          where: {
            id: APPLICATION_ID,
            status: PartnerClientApplicationStatusEnum.PENDING,
          },
        },
      )
    })

    it('stores no reason when none or a blank one is given', async () => {
      applications.findByPk.mockResolvedValue(rowFrom({}))

      await service.reject({
        id: APPLICATION_ID,
        actorUserId: ADMIN_ID,
        reason: '   ',
      })

      expect(applications.update.mock.calls[0][0].rejectionReason).toBeNull()
    })

    it('404s an unknown application', async () => {
      applications.update.mockResolvedValue([0])

      await expect(
        service.reject({ id: APPLICATION_ID, actorUserId: ADMIN_ID }),
      ).rejects.toBeInstanceOf(NotFoundException)
    })

    it('refuses an application already decided, keeping the first decision', async () => {
      applications.update.mockResolvedValue([0])
      applications.findByPk.mockResolvedValue(
        rowFrom({ status: PartnerClientApplicationStatusEnum.APPROVED }),
      )

      await expect(
        service.reject({ id: APPLICATION_ID, actorUserId: ADMIN_ID }),
      ).rejects.toBeInstanceOf(ConflictException)
    })
  })
})
