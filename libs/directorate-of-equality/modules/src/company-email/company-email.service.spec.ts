import { Op } from 'sequelize'

import { BadRequestException, HttpException, HttpStatus } from '@nestjs/common'

import { ResultWrapper } from '@dmr.is/types'

import { CompanyMailRecipient } from '../company/company.service.interface'
import { CompanyStatusEnum } from '../company/models/company.enums'
import { CompanyEventTypeEnum } from '../company/models/company-event.model'
import { ImportUploadBoundary } from '../import-upload/import-upload.service.interface'
import { buildMailboxDeliveryIdempotencyKey } from '../mailbox-delivery/mailbox-delivery.idempotency-key'
import { MailboxDeliveryKindEnum } from '../mailbox-delivery/models/mailbox-delivery.enums'
import { mergePdfs } from '../report-pdf/lib/merge'
import {
  CompanyEmailChannelEnum,
  CompanyEmailRecipientStatusEnum,
  CompanyEmailStatusEnum,
} from './models/company-email.enums'
import {
  COMPANY_EMAIL_RESUME_MAX_AGE_MS,
  COMPANY_EMAIL_STALE_MS,
  CompanyEmailService,
} from './company-email.service'

// The attachments below only start like a PDF; the merge itself is pdf-lib's.
jest.mock('../report-pdf/lib/merge', () => ({
  mergePdfs: jest.fn(async (buffers: Buffer[]) => buffers[0]),
}))

const ONE_MB = 1024 * 1024

/** A buffer of `size` bytes that starts like a PDF. */
const pdfBuffer = (size: number): Buffer => {
  const buffer = Buffer.alloc(size)
  buffer.write('%PDF-')
  return buffer
}

describe('CompanyEmailService', () => {
  const logger = {
    debug: jest.fn(),
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  }

  const companyService = {
    findMailRecipientsByIds: jest.fn(),
    findMailCandidatesByFilter: jest.fn(),
  }

  const companyEventService = { emitCustomEmailOutcome: jest.fn() }
  const mailService = { sendCustomEmail: jest.fn() }
  const uploadService = {
    createUpload: jest.fn(),
    fetchObject: jest.fn(),
    cleanupAfter: jest.fn(),
  }
  const aws = { uploadObject: jest.fn(), getObjectBuffer: jest.fn() }
  // Closed by default, as in prod today: every existing case is an email send.
  const mailboxOpen = { everyone: false as boolean | null, allows: jest.fn() }
  const mailboxDeliveryService = {
    mailboxOpenTest: jest.fn(),
    deliverToMailbox: jest.fn(),
    findDelivery: jest.fn(),
    rearmExhausted: jest.fn(),
  }
  const pdfRenderService = { renderHtml: jest.fn() }

  const companyEmailModel = {
    create: jest.fn(),
    update: jest.fn(),
    findOne: jest.fn(),
    findAll: jest.fn(),
    findOneOrThrow: jest.fn(),
    findByPk: jest.fn(),
  }
  const recipientModel = {
    bulkCreate: jest.fn(),
    findAll: jest.fn(),
    findOne: jest.fn(),
    update: jest.fn(),
    count: jest.fn(),
  }
  const attachmentModel = { bulkCreate: jest.fn(), findAll: jest.fn() }

  let service: CompanyEmailService

  const makeCompany = (
    overrides: Partial<CompanyMailRecipient> = {},
  ): CompanyMailRecipient => ({
    id: 'company-1',
    name: 'Fyrirtæki ehf.',
    nationalId: '5501234567',
    email: 'skra@fyrirtaeki.is',
    quarantined: false,
    ...overrides,
  })

  const validDto = {
    subject: 'Áminning',
    bodyHtml: '<p>Halló</p>',
    channel: CompanyEmailChannelEnum.EMAIL,
    companyIds: ['company-1'],
  }

  beforeEach(() => {
    jest.clearAllMocks()

    companyEmailModel.create.mockResolvedValue({ id: 'batch-1' })
    companyEmailModel.update.mockResolvedValue([1])
    // A fresh batch: QUEUED, so the delivery loop treats it as a first run.
    companyEmailModel.findOne.mockResolvedValue({
      status: CompanyEmailStatusEnum.QUEUED,
    })
    recipientModel.bulkCreate.mockResolvedValue([])
    recipientModel.findAll.mockResolvedValue([])
    attachmentModel.bulkCreate.mockResolvedValue([])
    attachmentModel.findAll.mockResolvedValue([])
    mailService.sendCustomEmail.mockResolvedValue({ ok: true })
    companyService.findMailRecipientsByIds.mockResolvedValue([makeCompany()])
    mailboxOpen.everyone = false
    mailboxOpen.allows.mockReturnValue(false)
    mailboxDeliveryService.mailboxOpenTest.mockResolvedValue(mailboxOpen)
    pdfRenderService.renderHtml.mockResolvedValue(Buffer.from('%PDF-letter'))

    service = new CompanyEmailService(
      logger as never,
      companyService as never,
      companyEventService as never,
      mailService as never,
      uploadService as never,
      aws as never,
      mailboxDeliveryService as never,
      pdfRenderService as never,
      companyEmailModel as never,
      recipientModel as never,
      attachmentModel as never,
    )
  })

  describe('recipient classification', () => {
    it('lists a deliverable company as a recipient', async () => {
      const preview = await service.preview(validDto)

      expect(preview.recipientCount).toBe(1)
      expect(preview.skippedCount).toBe(0)
      expect(preview.recipients[0]).toEqual({
        companyId: 'company-1',
        companyName: 'Fyrirtæki ehf.',
        email: 'skra@fyrirtaeki.is',
        channel: CompanyEmailChannelEnum.EMAIL,
      })
    })

    it('skips a quarantined company and says why', async () => {
      // `quarantined` halts all outbound activity, but the company must still be
      // listed: a recipient list that shrinks with no explanation cannot be
      // checked against the count the admin saw.
      companyService.findMailRecipientsByIds.mockResolvedValue([
        makeCompany({ quarantined: true }),
      ])

      const preview = await service.preview(validDto)

      expect(preview.recipientCount).toBe(0)
      expect(preview.skipped[0].reason).toBe(
        CompanyEmailRecipientStatusEnum.SKIPPED_QUARANTINED,
      )
    })

    it('reports a quarantined company with no email as quarantined', async () => {
      // Order matters: calling a halted company "no address" would send the admin
      // off to fill one in.
      companyService.findMailRecipientsByIds.mockResolvedValue([
        makeCompany({ quarantined: true, email: null }),
      ])

      const preview = await service.preview(validDto)

      expect(preview.skipped[0].reason).toBe(
        CompanyEmailRecipientStatusEnum.SKIPPED_QUARANTINED,
      )
    })

    it.each([
      ['null', null],
      ['empty', ''],
      ['not an address', 'ekki-netfang'],
      // nodemailer splits `to` on commas, so this would have delivered one
      // company's message to a second company.
      ['a comma-separated list', 'a@x.is, b@y.is'],
    ])('skips a company whose email is %s', async (_label, email) => {
      companyService.findMailRecipientsByIds.mockResolvedValue([
        makeCompany({ email }),
      ])

      const preview = await service.preview(validDto)

      expect(preview.recipientCount).toBe(0)
      expect(preview.skipped[0].reason).toBe(
        CompanyEmailRecipientStatusEnum.SKIPPED_NO_EMAIL,
      )
      // Nulled rather than echoed back: showing an unusable address would suggest
      // the mail would have gone to it.
      expect(preview.skipped[0].email).toBeNull()
    })

    it('replaces the stored address with the one the admin typed', async () => {
      const preview = await service.preview({
        ...validDto,
        recipientEmails: ['annad@fyrirtaeki.is'],
      })

      expect(preview.recipients[0].email).toBe('annad@fyrirtaeki.is')
    })

    it('makes one recipient out of each address on a single-company send', async () => {
      // One row per address, because each is its own message — see
      // `resolveRecipients`.
      const preview = await service.preview({
        ...validDto,
        recipientEmails: ['framkvaemdastjori@x.is', 'mannaudur@x.is'],
      })

      expect(preview.recipientCount).toBe(2)
      expect(preview.recipients.map((r) => r.email)).toEqual([
        'framkvaemdastjori@x.is',
        'mannaudur@x.is',
      ])
      expect(preview.recipients.map((r) => r.companyId)).toEqual([
        'company-1',
        'company-1',
      ])
    })

    it('trims and de-duplicates the addresses case-insensitively', async () => {
      // The same address twice is one message.
      const preview = await service.preview({
        ...validDto,
        recipientEmails: [' Skra@Fyrirtaeki.is ', 'skra@fyrirtaeki.is', '  '],
      })

      expect(preview.recipients.map((r) => r.email)).toEqual([
        'Skra@Fyrirtaeki.is',
      ])
    })

    it('rejects an address that is not a single address', async () => {
      // A 400, not the silent skip an unusable stored address gets: this one is a
      // typo in a field the admin is looking at. The comma case matters most —
      // nodemailer splits `to` on commas.
      await expect(
        service.preview({
          ...validDto,
          recipientEmails: ['a@x.is, b@y.is'],
        }),
      ).rejects.toBeInstanceOf(BadRequestException)
    })

    it('gives a quarantined company one skipped row however many addresses were typed', async () => {
      // Quarantine is a fact about the company; repeating it per address would
      // inflate the skipped count.
      companyService.findMailRecipientsByIds.mockResolvedValue([
        makeCompany({ quarantined: true }),
      ])

      const preview = await service.preview({
        ...validDto,
        recipientEmails: ['a@x.is', 'b@x.is'],
      })

      expect(preview.recipientCount).toBe(0)
      expect(preview.skipped).toHaveLength(1)
      expect(preview.skipped[0].reason).toBe(
        CompanyEmailRecipientStatusEnum.SKIPPED_QUARANTINED,
      )
    })

    it('ignores typed addresses when more than one company is addressed', async () => {
      // There is no single company a bulk send's addresses could belong to, and
      // applying one typed address to every company is not recoverable.
      companyService.findMailRecipientsByIds.mockResolvedValue([
        makeCompany({ id: 'a', email: 'a@x.is' }),
        makeCompany({ id: 'b', email: 'b@x.is' }),
      ])

      const preview = await service.preview({
        ...validDto,
        companyIds: ['a', 'b'],
        recipientEmails: ['override@x.is'],
      })

      expect(preview.recipients.map((r) => r.email)).toEqual([
        'a@x.is',
        'b@x.is',
      ])
    })
  })

  describe('recipient selection', () => {
    it('rejects a request naming neither companies nor a filter', async () => {
      await expect(
        service.preview({
          subject: 'a',
          bodyHtml: '<p>b</p>',
          channel: CompanyEmailChannelEnum.EMAIL,
        }),
      ).rejects.toBeInstanceOf(BadRequestException)
    })

    it('rejects a request naming both', async () => {
      await expect(
        service.preview({
          subject: 'a',
          bodyHtml: '<p>b</p>',
          channel: CompanyEmailChannelEnum.EMAIL,
          companyIds: ['company-1'],
          filter: {} as never,
        }),
      ).rejects.toBeInstanceOf(BadRequestException)
    })

    it('resolves a filter exactly as the register list and the modal do', async () => {
      companyService.findMailCandidatesByFilter.mockResolvedValue([
        makeCompany(),
      ])

      await service.preview({
        subject: 'a',
        bodyHtml: '<p>b</p>',
        channel: CompanyEmailChannelEnum.EMAIL,
        filter: { q: 'jafnréttiss' } as never,
      })

      // One resolution for the list, the candidates and the send: a search
      // that revealed a company on screen reaches it in the send too, which
      // is the 11 Dec bug ("Senda (0)").
      expect(companyService.findMailCandidatesByFilter).toHaveBeenCalledWith({
        q: 'jafnréttiss',
      })
    })

    it('refuses typed addresses on a mailbox send instead of ignoring them', async () => {
      mailboxOpen.everyone = true

      await expect(
        service.preview({
          ...validDto,
          channel: CompanyEmailChannelEnum.MAILBOX,
          recipientEmails: ['onnur@fyrirtaeki.is'],
        }),
      ).rejects.toMatchObject({
        response: expect.objectContaining({
          message: expect.stringContaining('EMAIL send only'),
        }),
      })
    })
  })

  describe('candidates', () => {
    it('lists every company the register shows for the filter, search hides lifted', async () => {
      companyService.findMailCandidatesByFilter.mockResolvedValue([
        makeCompany({ id: 'a', name: 'Jafnréttisstofa', email: null }),
      ])

      const result = await service.candidates({
        filter: { q: 'jafnréttiss' } as never,
      })

      // The register's own query, not the mail path's: a company the search
      // revealed must be listed, or the modal would show fewer than the list.
      expect(companyService.findMailCandidatesByFilter).toHaveBeenCalledWith({
        q: 'jafnréttiss',
      })
      expect(result).toEqual({
        candidates: [
          {
            companyId: 'a',
            companyName: 'Jafnréttisstofa',
            nationalId: '5501234567',
            email: null,
            mailboxSkipReason:
              CompanyEmailRecipientStatusEnum.SKIPPED_MAILBOX_CLOSED,
            emailSkipReason: CompanyEmailRecipientStatusEnum.SKIPPED_NO_EMAIL,
          },
        ],
        // Closed by default in this spec: the flag off.
        mailboxAvailable: false,
      })
    })

    it('gives each channel the reason the send itself would skip for', async () => {
      mailboxOpen.everyone = null
      mailboxOpen.allows.mockImplementation((kt: string) => kt === '1')
      companyService.findMailRecipientsByIds.mockResolvedValue([
        makeCompany({ id: 'a', nationalId: '1' }),
        makeCompany({ id: 'b', nationalId: '2', quarantined: true }),
        // Stored, but not one address: the send skips it, so the modal must.
        makeCompany({ id: 'c', nationalId: '1', email: 'a@x.is, b@x.is' }),
      ])

      const result = await service.candidates({ companyIds: ['a', 'b', 'c'] })

      expect(
        result.candidates.map(
          ({ companyId, mailboxSkipReason, emailSkipReason }) => ({
            companyId,
            mailboxSkipReason,
            emailSkipReason,
          }),
        ),
      ).toEqual([
        { companyId: 'a', mailboxSkipReason: null, emailSkipReason: null },
        {
          companyId: 'b',
          mailboxSkipReason:
            CompanyEmailRecipientStatusEnum.SKIPPED_QUARANTINED,
          emailSkipReason: CompanyEmailRecipientStatusEnum.SKIPPED_QUARANTINED,
        },
        {
          companyId: 'c',
          mailboxSkipReason: null,
          emailSkipReason: CompanyEmailRecipientStatusEnum.SKIPPED_NO_EMAIL,
        },
      ])
      // An allowlist naming someone: the option is available.
      expect(result.mailboxAvailable).toBe(true)
    })

    it('rejects a request naming neither companies nor a filter', async () => {
      await expect(service.candidates({})).rejects.toBeInstanceOf(
        BadRequestException,
      )
    })

    it('rejects a request naming both', async () => {
      await expect(
        service.candidates({ companyIds: ['a'], filter: {} as never }),
      ).rejects.toBeInstanceOf(BadRequestException)
    })
  })

  describe('retryRecipient', () => {
    // Real UUIDs: the mailbox key builder refuses anything else.
    const BATCH = '3a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d'
    const COMPANY = '0b1c9f5e-6a43-4c1e-9d2f-1f2a3b4c5d6e'
    const HOUR = 60 * 60 * 1000

    const makeRow = (overrides: Record<string, unknown> = {}) => ({
      id: 'row-1',
      companyEmailId: BATCH,
      companyId: COMPANY,
      companyName: 'Fyrirtæki ehf.',
      email: 'skra@fyrirtaeki.is',
      channel: CompanyEmailChannelEnum.EMAIL,
      status: CompanyEmailRecipientStatusEnum.PENDING,
      error: null,
      company: {
        id: COMPANY,
        status: 'ACTIVE',
        nationalId: '5501234567',
        quarantined: false,
      },
      update: jest.fn().mockResolvedValue(undefined),
      ...overrides,
    })

    // Fixed, so the takeover bound can be asserted exactly.
    const BATCH_ENDED_AT = new Date(Date.now() - HOUR / 2)
    const settledBatch = (overrides: Record<string, unknown> = {}) => ({
      id: BATCH,
      status: CompanyEmailStatusEnum.COMPLETED,
      subject: 'Áminning',
      bodyHtml: '<p>Halló</p>',
      attachments: [],
      // A sender's copy was asked for: a retry must not send it again.
      copyToEmail: 'disa@jafnretti.is',
      createdAt: new Date(Date.now() - HOUR),
      heartbeatAt: new Date(Date.now() - HOUR),
      completedAt: BATCH_ENDED_AT,
      ...overrides,
    })

    const exhaustedDelivery = {
      deliveryId: 'd-1',
      status: 'FAILED',
      documentFiled: false,
      sent: false,
      interrupted: false,
      inProgress: false,
      exhausted: true,
    }

    /**
     * The rows the retry finds, the rows its claim returns, and the rows it
     * then reloads to deliver.
     */
    const arrangeRows = (
      found: { id: string }[],
      claimed: { id: string }[] = found,
      delivered: unknown[] = claimed,
    ) => {
      recipientModel.findAll.mockReset()
      recipientModel.findAll
        .mockResolvedValueOnce(found)
        .mockResolvedValueOnce(delivered)
      recipientModel.update.mockReset()
      recipientModel.update
        .mockResolvedValueOnce([claimed.length, claimed])
        .mockResolvedValue([1])
    }

    beforeEach(() => {
      companyEmailModel.findOneOrThrow.mockResolvedValue(settledBatch())
      mailboxDeliveryService.findDelivery.mockResolvedValue(null)
      recipientModel.count.mockResolvedValue(0)
      arrangeRows([makeRow()])
    })

    it('sends every failed address of the company again, outside the batch loop', async () => {
      const a = makeRow({ id: 'row-a', email: 'a@fyrirtaeki.is' })
      const b = makeRow({ id: 'row-b', email: 'b@fyrirtaeki.is' })
      arrangeRows([a, b])

      await service.retryRecipient(BATCH, COMPANY, 'admin-2')

      // Both rows claimed in one conditional update: FAILED, or PENDING and
      // stale, and stamped so a live retry is not taken over.
      expect(recipientModel.update).toHaveBeenCalledWith(
        {
          status: CompanyEmailRecipientStatusEnum.PENDING,
          error: null,
          sendStartedAt: null,
        },
        {
          where: {
            id: ['row-a', 'row-b'],
            companyEmailId: BATCH,
            [Op.or]: [
              { status: CompanyEmailRecipientStatusEnum.FAILED },
              {
                // A claim whose send started is cut off, never taken over.
                status: CompanyEmailRecipientStatusEnum.PENDING,
                sendStartedAt: null,
                updatedAt: {
                  [Op.gt]: BATCH_ENDED_AT,
                  [Op.lt]: expect.any(Date),
                },
              },
            ],
          },
          returning: true,
        },
      )
      expect(mailService.sendCustomEmail.mock.calls.map(([to]) => to)).toEqual([
        'a@fyrirtaeki.is',
        'b@fyrirtaeki.is',
      ])
      // The batch is left alone: no status change, no second sender's copy.
      expect(companyEmailModel.update).not.toHaveBeenCalled()
      // One entry per address, by the admin who retried.
      expect(companyEventService.emitCustomEmailOutcome).toHaveBeenCalledTimes(
        2,
      )
      const [companyId, , , , , actor] =
        companyEventService.emitCustomEmailOutcome.mock.calls[0]
      expect(companyId).toBe(COMPANY)
      expect(actor).toBe('admin-2')
    })

    it('takes over a PENDING row only once it has been untouched for the stale window', async () => {
      const before = Date.now()
      await service.retryRecipient(BATCH, COMPANY, 'admin-2')
      const after = Date.now()

      const [, { where }] = recipientModel.update.mock.calls[0]
      const bound: Date = where[Op.or][1].updatedAt[Op.lt]
      // COMPANY_EMAIL_STALE_MS is 40 minutes, read between the two clocks.
      const stale = 40 * 60 * 1000
      expect(bound.getTime()).toBeGreaterThanOrEqual(before - stale)
      expect(bound.getTime()).toBeLessThanOrEqual(after - stale)
    })

    it('takes over only a PENDING row a retry claimed after the batch ended, never one the batch run left', async () => {
      await service.retryRecipient(BATCH, COMPANY, 'admin-2')

      const [, { where }] = recipientModel.update.mock.calls[0]
      expect(where[Op.or][1].updatedAt[Op.gt]).toBe(BATCH_ENDED_AT)
    })

    it('claims only FAILED rows of an ended batch with no end time', async () => {
      companyEmailModel.findOneOrThrow.mockResolvedValue(
        settledBatch({
          status: CompanyEmailStatusEnum.FAILED,
          completedAt: null,
        }),
      )

      await service.retryRecipient(BATCH, COMPANY, 'admin-2')

      const [, { where }] = recipientModel.update.mock.calls[0]
      expect(where[Op.or]).toEqual([
        { status: CompanyEmailRecipientStatusEnum.FAILED },
      ])
    })

    it('delivers only the rows its own claim took', async () => {
      const a = makeRow({ id: 'row-a' })
      const b = makeRow({ id: 'row-b' })
      // Another retry took row-b between the read and the claim.
      arrangeRows([a, b], [{ id: 'row-a' }], [a])

      await service.retryRecipient(BATCH, COMPANY, 'admin-2')

      expect(recipientModel.findAll).toHaveBeenLastCalledWith(
        expect.objectContaining({
          where: {
            id: ['row-a'],
            status: CompanyEmailRecipientStatusEnum.PENDING,
          },
        }),
      )
    })

    it('retries a row of a batch that aborted', async () => {
      companyEmailModel.findOneOrThrow.mockResolvedValue(
        settledBatch({ status: CompanyEmailStatusEnum.FAILED }),
      )

      await service.retryRecipient(BATCH, COMPANY, 'admin-2')

      expect(mailService.sendCustomEmail).toHaveBeenCalledTimes(1)
    })

    it('puts a row back to FAILED when its retry throws, so it can be retried again', async () => {
      mailService.sendCustomEmail.mockRejectedValue(new Error('db gone'))
      const row = makeRow()
      row.update.mockRejectedValue(new Error('db gone'))
      arrangeRows([makeRow()], [{ id: 'row-1' }], [row])

      await service.retryRecipient(BATCH, COMPANY, 'admin-2')

      expect(recipientModel.update).toHaveBeenLastCalledWith(
        expect.objectContaining({
          status: CompanyEmailRecipientStatusEnum.FAILED,
        }),
        {
          where: {
            id: 'row-1',
            status: CompanyEmailRecipientStatusEnum.PENDING,
          },
        },
      )
    })

    it("files a mailbox retry under the batch's own delivery key", async () => {
      mailboxOpen.everyone = true
      arrangeRows([
        makeRow({ channel: CompanyEmailChannelEnum.MAILBOX, email: null }),
      ])
      mailboxDeliveryService.deliverToMailbox.mockResolvedValue({
        status: 'SENT',
        deliveryId: 'd-1',
      })
      const key = buildMailboxDeliveryIdempotencyKey({
        kind: MailboxDeliveryKindEnum.COMPANY_MESSAGE,
        companyId: COMPANY,
        discriminator: BATCH,
      })

      await service.retryRecipient(BATCH, COMPANY, 'admin-2')

      // The same key the first attempt used, so One files the letter once.
      expect(mailboxDeliveryService.findDelivery).toHaveBeenCalledWith(key)
      expect(mailboxDeliveryService.deliverToMailbox).toHaveBeenCalledWith(
        expect.objectContaining({ idempotencyKey: key }),
      )
      expect(mailService.sendCustomEmail).not.toHaveBeenCalled()
    })

    it('re-arms a delivery key that spent its attempts, after the claim', async () => {
      mailboxOpen.everyone = true
      arrangeRows([makeRow({ channel: CompanyEmailChannelEnum.MAILBOX })])
      mailboxDeliveryService.findDelivery.mockResolvedValue(exhaustedDelivery)
      mailboxDeliveryService.rearmExhausted.mockResolvedValue(true)
      mailboxDeliveryService.deliverToMailbox.mockResolvedValue({
        status: 'SENT',
        deliveryId: 'd-1',
      })

      await service.retryRecipient(BATCH, COMPANY, 'admin-2')

      expect(mailboxDeliveryService.rearmExhausted).toHaveBeenCalledWith(
        'd-1',
        'FAILED',
        expect.stringContaining('admin-2'),
      )
      expect(recipientModel.update.mock.invocationCallOrder[0]).toBeLessThan(
        mailboxDeliveryService.rearmExhausted.mock.invocationCallOrder[0],
      )
      expect(mailboxDeliveryService.deliverToMailbox).toHaveBeenCalled()
    })

    it('refuses, for the request to roll its claim back, when the re-arm loses its race', async () => {
      mailboxOpen.everyone = true
      arrangeRows([makeRow({ channel: CompanyEmailChannelEnum.MAILBOX })])
      mailboxDeliveryService.findDelivery.mockResolvedValue(exhaustedDelivery)
      mailboxDeliveryService.rearmExhausted.mockResolvedValue(false)

      await expect(
        service.retryRecipient(BATCH, COMPANY, 'admin-2'),
      ).rejects.toMatchObject({
        response: expect.objectContaining({
          message: expect.stringContaining('no failed delivery'),
        }),
      })
      expect(mailboxDeliveryService.deliverToMailbox).not.toHaveBeenCalled()
    })

    it('records a retried email that went out as SENT when its write throws, not FAILED', async () => {
      // The email is out; only the write after it threw. A put-back to
      // FAILED would offer "Reyna aftur" and email the company again.
      const row = makeRow()
      row.update
        .mockResolvedValueOnce(undefined) // the send marker
        .mockRejectedValue(new Error('db gone'))
      arrangeRows([makeRow()], [{ id: 'row-1' }], [row])

      await service.retryRecipient(BATCH, COMPANY, 'admin-2')

      expect(mailService.sendCustomEmail).toHaveBeenCalledTimes(1)
      expect(recipientModel.update).toHaveBeenLastCalledWith(
        expect.objectContaining({
          status: CompanyEmailRecipientStatusEnum.SENT,
        }),
        {
          where: {
            id: 'row-1',
            status: CompanyEmailRecipientStatusEnum.PENDING,
          },
          transaction: null,
        },
      )
      expect(recipientModel.update).not.toHaveBeenCalledWith(
        expect.objectContaining({
          status: CompanyEmailRecipientStatusEnum.FAILED,
        }),
        expect.anything(),
      )
      expect(companyEventService.emitCustomEmailOutcome).toHaveBeenCalledWith(
        COMPANY,
        expect.anything(),
        CompanyEventTypeEnum.CUSTOM_EMAIL_SENT,
        BATCH,
        expect.anything(),
        'admin-2',
        expect.anything(),
      )
    })

    it('leaves a retried row PENDING with its send marker, never FAILED, when the rewrite fails too', async () => {
      // Should the email be out, a put-back to FAILED would offer it again.
      // The marker keeps every retry off it until the resume task records it
      // unconfirmed.
      const row = makeRow()
      row.update
        .mockResolvedValueOnce(undefined)
        .mockRejectedValue(new Error('db gone'))
      arrangeRows([makeRow()], [{ id: 'row-1' }], [row])
      recipientModel.update
        .mockReset()
        .mockResolvedValueOnce([1, [{ id: 'row-1' }]])
        .mockRejectedValueOnce(new Error('still down'))

      await service.retryRecipient(BATCH, COMPANY, 'admin-2')

      expect(row.update).toHaveBeenNthCalledWith(1, {
        sendStartedAt: expect.any(Date),
      })
      expect(row.update).not.toHaveBeenCalledWith({ sendStartedAt: null })
      expect(recipientModel.update).not.toHaveBeenCalledWith(
        expect.objectContaining({
          status: CompanyEmailRecipientStatusEnum.FAILED,
        }),
        expect.anything(),
      )
      expect(logger.error).toHaveBeenCalledWith(
        expect.stringContaining('outcome could not be recorded'),
        expect.objectContaining({ recipientId: 'row-1' }),
      )
    })

    it('writes the entry of a retry whose first write landed and only its reply was lost', async () => {
      const row = makeRow()
      row.update
        .mockResolvedValueOnce(undefined)
        .mockRejectedValue(new Error('db gone'))
      arrangeRows([makeRow()], [{ id: 'row-1' }], [row])
      recipientModel.update
        .mockReset()
        .mockResolvedValueOnce([1, [{ id: 'row-1' }]])
        .mockResolvedValueOnce([0])
      recipientModel.findOne.mockResolvedValueOnce({
        status: CompanyEmailRecipientStatusEnum.SENT,
      })

      await service.retryRecipient(BATCH, COMPANY, 'admin-2')

      expect(companyEventService.emitCustomEmailOutcome).toHaveBeenCalledWith(
        COMPANY,
        expect.anything(),
        CompanyEventTypeEnum.CUSTOM_EMAIL_SENT,
        BATCH,
        'Áminning',
        'admin-2',
        expect.anything(),
      )
    })

    it('rewrites a retried mailbox letter One sent when its write throws', async () => {
      mailboxOpen.everyone = true
      const row = makeRow({ channel: CompanyEmailChannelEnum.MAILBOX })
      row.update
        .mockResolvedValueOnce(undefined)
        .mockRejectedValue(new Error('db gone'))
      arrangeRows(
        [makeRow({ channel: CompanyEmailChannelEnum.MAILBOX })],
        [{ id: 'row-1' }],
        [row],
      )
      mailboxDeliveryService.deliverToMailbox.mockResolvedValue({
        status: 'SENT',
        deliveryId: 'd-1',
      })

      await service.retryRecipient(BATCH, COMPANY, 'admin-2')

      expect(recipientModel.update).toHaveBeenLastCalledWith(
        expect.objectContaining({
          status: CompanyEmailRecipientStatusEnum.SENT,
          channel: CompanyEmailChannelEnum.MAILBOX,
        }),
        {
          where: {
            id: 'row-1',
            status: CompanyEmailRecipientStatusEnum.PENDING,
          },
          transaction: null,
        },
      )
    })

    it('puts a retry whose delivery threw back to FAILED and clears its send marker', async () => {
      const row = makeRow()
      arrangeRows([makeRow()], [{ id: 'row-1' }], [row])
      mailService.sendCustomEmail.mockRejectedValueOnce(
        new Error('pool closed'),
      )

      await service.retryRecipient(BATCH, COMPANY, 'admin-2')

      expect(row.update).toHaveBeenLastCalledWith({ sendStartedAt: null })
      expect(recipientModel.update).toHaveBeenLastCalledWith(
        expect.objectContaining({
          status: CompanyEmailRecipientStatusEnum.FAILED,
        }),
        expect.anything(),
      )
    })

    it('logs a put-back that fails, leaving the row for a later takeover', async () => {
      mailService.sendCustomEmail.mockRejectedValue(new Error('smtp gone'))
      const row = makeRow()
      row.update.mockRejectedValue(new Error('db gone'))
      arrangeRows([makeRow()], [{ id: 'row-1' }], [row])
      recipientModel.update
        .mockReset()
        .mockResolvedValueOnce([1, [{ id: 'row-1' }]])
        .mockRejectedValue(new Error('db still gone'))

      await service.retryRecipient(BATCH, COMPANY, 'admin-2')

      expect(logger.error).toHaveBeenCalledWith(
        'Could not put a failed company message retry back to FAILED',
        expect.objectContaining({ errorMessage: 'db still gone' }),
      )
    })

    it('logs, and sends nothing, when the retry cannot read its rows', async () => {
      recipientModel.findAll.mockReset()
      recipientModel.findAll
        .mockResolvedValueOnce([makeRow()])
        .mockRejectedValueOnce(new Error('pool timeout'))

      await service.retryRecipient(BATCH, COMPANY, 'admin-2')

      expect(mailService.sendCustomEmail).not.toHaveBeenCalled()
      expect(logger.error).toHaveBeenCalledWith(
        'Company message retry could not read its rows',
        expect.anything(),
      )
    })

    it('does not re-arm when the claim is lost', async () => {
      mailboxOpen.everyone = true
      arrangeRows([makeRow({ channel: CompanyEmailChannelEnum.MAILBOX })], [])
      mailboxDeliveryService.findDelivery.mockResolvedValue(exhaustedDelivery)

      await expect(
        service.retryRecipient(BATCH, COMPANY, 'admin-2'),
      ).rejects.toBeDefined()

      expect(mailboxDeliveryService.rearmExhausted).not.toHaveBeenCalled()
    })

    it('retries a delivery One settled NOT_SENT with its document filed', async () => {
      mailboxOpen.everyone = true
      arrangeRows([makeRow({ channel: CompanyEmailChannelEnum.MAILBOX })])
      mailboxDeliveryService.findDelivery.mockResolvedValue({
        ...exhaustedDelivery,
        documentFiled: true,
        exhausted: false,
      })
      mailboxDeliveryService.deliverToMailbox.mockResolvedValue({
        status: 'SENT',
        deliveryId: 'd-1',
      })

      await service.retryRecipient(BATCH, COMPANY, 'admin-2')

      // The saved document id takes it straight to the send step.
      expect(mailboxDeliveryService.deliverToMailbox).toHaveBeenCalled()
    })

    it('lets a retry through when One already SENT the letter, and records it SENT', async () => {
      // A row failed after One sent (a stranded batch's sweep, or a write
      // that threw): the same key answers SENT without a call to One.
      mailboxOpen.everyone = true
      const row = makeRow({ channel: CompanyEmailChannelEnum.MAILBOX })
      arrangeRows([row], [{ id: 'row-1' }], [row])
      mailboxDeliveryService.findDelivery.mockResolvedValue({
        ...exhaustedDelivery,
        status: 'SENT',
        sent: true,
        documentFiled: true,
        exhausted: false,
      })
      mailboxDeliveryService.deliverToMailbox.mockResolvedValue({
        status: 'SENT',
        deliveryId: 'd-1',
      })

      await service.retryRecipient(BATCH, COMPANY, 'admin-2')

      expect(mailboxDeliveryService.rearmExhausted).not.toHaveBeenCalled()
      expect(row.update).toHaveBeenCalledWith(
        expect.objectContaining({
          status: CompanyEmailRecipientStatusEnum.SENT,
        }),
      )
    })

    it('records a retry that finds One unavailable as FAILED, not deferred', async () => {
      mailboxOpen.everyone = true
      const row = makeRow({ channel: CompanyEmailChannelEnum.MAILBOX })
      arrangeRows([row], [{ id: 'row-1' }], [row])
      mailboxDeliveryService.deliverToMailbox.mockResolvedValue({
        status: 'UNAVAILABLE',
      })

      await service.retryRecipient(BATCH, COMPANY, 'admin-2')

      expect(row.update).toHaveBeenCalledWith(
        expect.objectContaining({
          status: CompanyEmailRecipientStatusEnum.FAILED,
        }),
      )
      expect(companyEventService.emitCustomEmailOutcome).toHaveBeenCalled()
    })

    it('reads an archived attachment from the archive bucket', async () => {
      const previous = process.env.AWS_DOE_COMPANY_FILES_BUCKET
      process.env.AWS_DOE_COMPANY_FILES_BUCKET = 'archive'
      try {
        companyEmailModel.findOneOrThrow.mockResolvedValue(
          settledBatch({
            attachments: [
              {
                companyEmailId: BATCH,
                filename: 'bref.pdf',
                s3Key: 'company-emails/batch-1/x.pdf',
                archived: true,
              },
            ],
          }),
        )
        aws.getObjectBuffer.mockResolvedValue({
          unwrap: () => Buffer.from('%PDF-archived'),
        })

        await service.retryRecipient(BATCH, COMPANY, 'admin-2')

        expect(aws.getObjectBuffer).toHaveBeenCalledWith(
          'company-emails/batch-1/x.pdf',
          'archive',
          expect.any(Object),
        )
        expect(uploadService.fetchObject).not.toHaveBeenCalled()
      } finally {
        // Deleted, not assigned: `process.env.X = undefined` stores the
        // string "undefined", a truthy bucket for every later test.
        if (previous === undefined)
          delete process.env.AWS_DOE_COMPANY_FILES_BUCKET
        else process.env.AWS_DOE_COMPANY_FILES_BUCKET = previous
      }
    })

    const findsOnly = (rows: unknown[]) => () => {
      recipientModel.findAll.mockReset()
      recipientModel.findAll.mockResolvedValue(rows)
    }
    const mailboxRow = () =>
      makeRow({ channel: CompanyEmailChannelEnum.MAILBOX })

    it.each([
      ['the company has no FAILED row', 'no failed delivery', findsOnly([])],
      [
        'another retry is still delivering',
        'retry of this company is still under way',
        () => {
          findsOnly([])()
          recipientModel.count.mockResolvedValue(1)
        },
      ],
      [
        'the batch is still sending',
        'still being sent',
        () =>
          companyEmailModel.findOneOrThrow.mockResolvedValue(
            settledBatch({
              status: CompanyEmailStatusEnum.SENDING,
              heartbeatAt: new Date(),
            }),
          ),
      ],
      [
        'a run past the resume window still beats',
        'still being sent',
        () =>
          companyEmailModel.findOneOrThrow.mockResolvedValue(
            settledBatch({
              status: CompanyEmailStatusEnum.SENDING,
              createdAt: new Date(Date.now() - 25 * HOUR),
              heartbeatAt: new Date(),
            }),
          ),
      ],
      [
        // Until endStrandedBatches ends it: its sweep would fail a row this
        // retry had claimed, mid-send.
        'the batch is stranded past the resume window',
        'being closed',
        () =>
          companyEmailModel.findOneOrThrow.mockResolvedValue(
            settledBatch({
              status: CompanyEmailStatusEnum.SENDING,
              createdAt: new Date(Date.now() - 25 * HOUR),
              heartbeatAt: new Date(Date.now() - 2 * HOUR),
            }),
          ),
      ],
      [
        // A batch whose loop has not started yet is the resume task's too.
        'the batch is queued',
        'still being sent',
        () =>
          companyEmailModel.findOneOrThrow.mockResolvedValue(
            settledBatch({ status: CompanyEmailStatusEnum.QUEUED }),
          ),
      ],
      [
        'the batch waits for the resume task',
        'still being sent',
        () =>
          companyEmailModel.findOneOrThrow.mockResolvedValue(
            settledBatch({ status: CompanyEmailStatusEnum.SENDING }),
          ),
      ],
      [
        'the company is quarantined',
        'quarantined',
        findsOnly([
          makeRow({
            company: {
              id: COMPANY,
              status: 'ACTIVE',
              nationalId: '5501234567',
              quarantined: true,
            },
          }),
        ]),
      ],
      [
        'the mailbox is no longer open for the company',
        'mailbox is not open',
        findsOnly([mailboxRow()]),
      ],
      [
        'One answered UNCERTAIN',
        'may have reached One',
        () => {
          mailboxOpen.everyone = true
          findsOnly([mailboxRow()])()
          mailboxDeliveryService.findDelivery.mockResolvedValue({
            ...exhaustedDelivery,
            status: 'UNCERTAIN',
            documentFiled: true,
            exhausted: false,
          })
        },
      ],
      [
        'a call to One was cut off',
        'may have reached One',
        () => {
          mailboxOpen.everyone = true
          findsOnly([mailboxRow()])()
          mailboxDeliveryService.findDelivery.mockResolvedValue({
            ...exhaustedDelivery,
            interrupted: true,
            exhausted: false,
          })
        },
      ],
      [
        // A migration ahead of the code, or a rollback: never read as safe.
        'the delivery has a status this code does not know',
        'may have reached One',
        () => {
          mailboxOpen.everyone = true
          findsOnly([mailboxRow()])()
          mailboxDeliveryService.findDelivery.mockResolvedValue({
            ...exhaustedDelivery,
            status: 'ARCHIVED',
            exhausted: false,
          })
        },
      ],
      [
        'a mailbox call holds a live lease',
        'still being sent',
        () => {
          mailboxOpen.everyone = true
          findsOnly([mailboxRow()])()
          mailboxDeliveryService.findDelivery.mockResolvedValue({
            ...exhaustedDelivery,
            inProgress: true,
            exhausted: false,
          })
        },
      ],
    ])(
      'refuses when %s, and writes and sends nothing',
      async (_, message, arrange) => {
        arrange()

        await expect(
          service.retryRecipient(BATCH, COMPANY, 'admin-2'),
        ).rejects.toMatchObject({
          response: expect.objectContaining({
            message: expect.stringContaining(message),
          }),
        })

        expect(recipientModel.update).not.toHaveBeenCalled()
        expect(mailboxDeliveryService.rearmExhausted).not.toHaveBeenCalled()
        expect(mailService.sendCustomEmail).not.toHaveBeenCalled()
        expect(mailboxDeliveryService.deliverToMailbox).not.toHaveBeenCalled()
        expect(companyEmailModel.update).not.toHaveBeenCalled()
      },
    )

    it('counts as a retry under way only rows touched after the batch ended', async () => {
      findsOnly([])()
      recipientModel.count.mockResolvedValue(0)

      await expect(
        service.retryRecipient(BATCH, COMPANY, 'admin-2'),
      ).rejects.toBeDefined()

      expect(recipientModel.count).toHaveBeenCalledWith({
        where: {
          companyEmailId: BATCH,
          companyId: COMPANY,
          status: CompanyEmailRecipientStatusEnum.PENDING,
          updatedAt: { [Op.gt]: BATCH_ENDED_AT },
        },
      })
    })

    it('refuses when another retry claimed the rows first', async () => {
      arrangeRows([makeRow()], [])

      await expect(
        service.retryRecipient(BATCH, COMPANY, 'admin-2'),
      ).rejects.toMatchObject({
        response: expect.objectContaining({
          message: expect.stringContaining('no failed delivery'),
        }),
      })
      expect(mailService.sendCustomEmail).not.toHaveBeenCalled()
    })
  })

  describe('endStrandedBatches', () => {
    const DAY = 24 * 60 * 60 * 1000
    const stranded = (overrides: Record<string, unknown> = {}) => ({
      id: 'batch-old',
      subject: 'Innköllun',
      createdByUserId: 'user-7',
      heartbeatAt: new Date(Date.now() - DAY),
      ...overrides,
    })

    beforeEach(() => {
      companyEmailModel.findAll = jest.fn()
      recipientModel.update.mockReset().mockResolvedValue([1])
      recipientModel.findAll
        .mockReset()
        .mockResolvedValue([
          { id: 'row-a', companyId: 'a', companyName: 'A ehf.', company: null },
        ])
    })

    it('ends a batch past the resume window and gives each company it missed a retry', async () => {
      const batch = stranded()
      companyEmailModel.findAll.mockResolvedValue([batch])
      companyEmailModel.update.mockResolvedValue([1])

      const before = Date.now()
      await expect(service.endStrandedBatches()).resolves.toBe(1)
      const after = Date.now()

      const [values, { where, transaction }] =
        companyEmailModel.update.mock.calls[0]
      expect(values).toMatchObject({ status: CompanyEmailStatusEnum.FAILED })
      // Committed on its own, outside any ambient transaction.
      expect(transaction).toBeNull()
      // Conditional on the heartbeat it was read with: a live run is not
      // ended under it.
      expect(where).toMatchObject({
        id: 'batch-old',
        heartbeatAt: batch.heartbeatAt,
        status: [CompanyEmailStatusEnum.QUEUED, CompanyEmailStatusEnum.SENDING],
      })
      // The finder's age and stale-heartbeat bounds, read between two clocks.
      const [{ where: found }] = companyEmailModel.findAll.mock.calls[0]
      const [stale, never] = found[Op.or]
      const tooOld = found.createdAt[Op.lt].getTime()
      expect(tooOld).toBeGreaterThanOrEqual(
        before - COMPANY_EMAIL_RESUME_MAX_AGE_MS,
      )
      expect(tooOld).toBeLessThanOrEqual(
        after - COMPANY_EMAIL_RESUME_MAX_AGE_MS,
      )
      const quiet = stale.heartbeatAt[Op.lt].getTime()
      expect(quiet).toBeGreaterThanOrEqual(before - COMPANY_EMAIL_STALE_MS)
      expect(quiet).toBeLessThanOrEqual(after - COMPANY_EMAIL_STALE_MS)
      expect(never).toEqual({ heartbeatAt: null })
      // Rows are swept only if untouched since the batch ended.
      const [{ where: swept }] = recipientModel.findAll.mock.calls[0]
      expect(swept.updatedAt[Op.lte]).toBe(values.completedAt)
      expect(companyEventService.emitCustomEmailOutcome).toHaveBeenCalledWith(
        'a',
        expect.anything(),
        CompanyEventTypeEnum.CUSTOM_EMAIL_FAILED,
        'batch-old',
        'Innköllun',
        'user-7',
        expect.anything(),
      )
      // Nothing is sent late.
      expect(mailService.sendCustomEmail).not.toHaveBeenCalled()
      expect(mailboxDeliveryService.deliverToMailbox).not.toHaveBeenCalled()
      // Its attachments go to the audit record, as for any ended batch.
      expect(attachmentModel.findAll).toHaveBeenCalledWith({
        where: { companyEmailId: 'batch-old', archived: false },
      })
    })

    it('leaves a batch alone when a run beat it meanwhile', async () => {
      companyEmailModel.findAll.mockResolvedValue([stranded()])
      companyEmailModel.update.mockResolvedValue([0])

      await expect(service.endStrandedBatches()).resolves.toBe(0)

      expect(recipientModel.findAll).not.toHaveBeenCalled()
      expect(companyEventService.emitCustomEmailOutcome).not.toHaveBeenCalled()
    })

    it('ends a batch whose loop never started, by its null heartbeat', async () => {
      companyEmailModel.findAll.mockResolvedValue([
        stranded({ heartbeatAt: null }),
      ])
      companyEmailModel.update.mockResolvedValue([1])

      await service.endStrandedBatches()

      const [, { where }] = companyEmailModel.update.mock.calls[0]
      expect(where.heartbeatAt).toEqual({ [Op.is]: null })
    })
  })

  // A cut-off letter is read from its delivery, as a thrown delivery is.
  const MAILBOX_COMPANY = '0b1c9f5e-6a43-4c1e-9d2f-1f2a3b4c5d6e'
  const deliveryState = (overrides: Record<string, unknown>) => ({
    status: 'PENDING',
    documentFiled: false,
    interrupted: false,
    inProgress: false,
    sent: false,
    ...overrides,
  })
  const CUT_OFF_LETTER_CASES = [
    [
      'no delivery, so nothing reached One: FAILED, retryable',
      () => mailboxDeliveryService.findDelivery.mockResolvedValueOnce(null),
      CompanyEmailRecipientStatusEnum.FAILED,
      CompanyEventTypeEnum.CUSTOM_EMAIL_FAILED,
    ],
    [
      'sent by its own record: SENT',
      () =>
        mailboxDeliveryService.findDelivery.mockResolvedValueOnce(
          deliveryState({ status: 'SENT', documentFiled: true, sent: true }),
        ),
      CompanyEmailRecipientStatusEnum.SENT,
      CompanyEventTypeEnum.CUSTOM_EMAIL_SENT,
    ],
    [
      'UNCERTAIN: MAILBOX_UNCONFIRMED',
      () =>
        mailboxDeliveryService.findDelivery.mockResolvedValueOnce(
          deliveryState({ status: 'UNCERTAIN' }),
        ),
      CompanyEmailRecipientStatusEnum.MAILBOX_UNCONFIRMED,
      CompanyEventTypeEnum.CUSTOM_EMAIL_UNCONFIRMED,
    ],
    [
      'unreadable: MAILBOX_UNCONFIRMED',
      () =>
        mailboxDeliveryService.findDelivery.mockRejectedValueOnce(
          new Error('db gone'),
        ),
      CompanyEmailRecipientStatusEnum.MAILBOX_UNCONFIRMED,
      CompanyEventTypeEnum.CUSTOM_EMAIL_UNCONFIRMED,
    ],
  ] as const

  describe('sweepEndedBatches', () => {
    const ended = new Date(Date.now() - 2 * 60 * 60 * 1000)
    const batch = (overrides: Record<string, unknown> = {}) => ({
      id: 'batch-x',
      subject: 'Innköllun',
      createdByUserId: 'user-7',
      completedAt: ended,
      ...overrides,
    })
    const leftRow = (overrides: Record<string, unknown> = {}) => ({
      id: 'row-a',
      companyId: 'a',
      companyName: 'A ehf.',
      channel: CompanyEmailChannelEnum.EMAIL,
      sendStartedAt: null,
      company: null,
      ...overrides,
    })

    beforeEach(() => {
      recipientModel.update.mockReset().mockResolvedValue([1])
      recipientModel.findAll.mockReset()
      companyEmailModel.findAll.mockReset()
      companyEmailModel.update.mockReset().mockResolvedValue([1])
    })

    it('looks only at FAILED batches not yet swept, ended at least a tick ago, oldest first', async () => {
      companyEmailModel.findAll.mockResolvedValueOnce([])
      const before = Date.now()
      await expect(service.sweepEndedBatches()).resolves.toBe(0)
      const after = Date.now()

      const [query] = companyEmailModel.findAll.mock.calls[0]
      expect(query).toMatchObject({
        where: {
          status: CompanyEmailStatusEnum.FAILED,
          leftoversSweptAt: null,
        },
        order: [['completedAt', 'ASC']],
        limit: 20,
        transaction: null,
      })
      const bound: Date = query.where.completedAt[Op.lt]
      const tick = 5 * 60 * 1000
      expect(bound.getTime()).toBeGreaterThanOrEqual(before - tick)
      expect(bound.getTime()).toBeLessThanOrEqual(after - tick)
      expect(recipientModel.findAll).not.toHaveBeenCalled()
    })

    it('fails the rows the run left, with their entries, then marks the batch swept', async () => {
      companyEmailModel.findAll.mockResolvedValueOnce([batch()])
      recipientModel.findAll.mockResolvedValueOnce([leftRow()])

      await expect(service.sweepEndedBatches()).resolves.toBe(1)

      // Only rows the run left, untouched since the end: never a retry's claim.
      expect(recipientModel.findAll.mock.calls[0][0].where).toEqual({
        companyEmailId: 'batch-x',
        status: CompanyEmailRecipientStatusEnum.PENDING,
        updatedAt: { [Op.lte]: ended },
      })
      expect(companyEventService.emitCustomEmailOutcome).toHaveBeenCalledWith(
        'a',
        expect.anything(),
        CompanyEventTypeEnum.CUSTOM_EMAIL_FAILED,
        'batch-x',
        'Innköllun',
        'user-7',
        expect.anything(),
      )
      expect(companyEmailModel.update).toHaveBeenCalledWith(
        { leftoversSweptAt: expect.any(Date) },
        { where: { id: 'batch-x' }, transaction: null },
      )
      expect(mailService.sendCustomEmail).not.toHaveBeenCalled()
    })

    it('records an email row cut off mid-send EMAIL_UNCONFIRMED, clearing its marker, with no "Reyna aftur"', async () => {
      companyEmailModel.findAll.mockResolvedValueOnce([batch()])
      recipientModel.findAll.mockResolvedValueOnce([
        leftRow({ sendStartedAt: new Date(ended.getTime() - 1000) }),
      ])

      await service.sweepEndedBatches()

      expect(recipientModel.update).toHaveBeenCalledWith(
        {
          status: CompanyEmailRecipientStatusEnum.EMAIL_UNCONFIRMED,
          channel: CompanyEmailChannelEnum.EMAIL,
          error: expect.stringContaining('may have gone out'),
          sentAt: null,
          sendStartedAt: null,
        },
        expect.anything(),
      )
      expect(companyEventService.emitCustomEmailOutcome).toHaveBeenCalledWith(
        'a',
        expect.anything(),
        CompanyEventTypeEnum.CUSTOM_EMAIL_UNCONFIRMED,
        'batch-x',
        'Innköllun',
        'user-7',
        expect.anything(),
      )
      expect(mailboxDeliveryService.findDelivery).not.toHaveBeenCalled()
    })

    it.each(CUT_OFF_LETTER_CASES)(
      'records a letter cut off mid-send as its delivery reads: %s',
      async (_label, arrangeRead, status, eventType) => {
        arrangeRead()
        companyEmailModel.findAll.mockResolvedValueOnce([batch()])
        recipientModel.findAll.mockResolvedValueOnce([
          leftRow({
            companyId: MAILBOX_COMPANY,
            channel: CompanyEmailChannelEnum.MAILBOX,
            sendStartedAt: new Date(ended.getTime() - 1000),
          }),
        ])

        await service.sweepEndedBatches()

        expect(mailboxDeliveryService.findDelivery).toHaveBeenCalledWith(
          buildMailboxDeliveryIdempotencyKey({
            kind: MailboxDeliveryKindEnum.COMPANY_MESSAGE,
            companyId: MAILBOX_COMPANY,
            discriminator: 'batch-x',
          }),
        )
        expect(recipientModel.update).toHaveBeenCalledWith(
          expect.objectContaining({
            status,
            channel: CompanyEmailChannelEnum.MAILBOX,
            sendStartedAt: null,
          }),
          expect.anything(),
        )
        expect(companyEventService.emitCustomEmailOutcome).toHaveBeenCalledWith(
          MAILBOX_COMPANY,
          expect.anything(),
          eventType,
          'batch-x',
          'Innköllun',
          'user-7',
          expect.anything(),
        )
      },
    )

    it('logs, and still counts the rows settled, when the swept mark cannot be written', async () => {
      companyEmailModel.findAll.mockResolvedValueOnce([batch()])
      recipientModel.findAll.mockResolvedValueOnce([leftRow()])
      companyEmailModel.update.mockRejectedValueOnce(new Error('db gone'))

      await expect(service.sweepEndedBatches()).resolves.toBe(1)
      expect(logger.warn).toHaveBeenCalledWith(
        'Could not mark a company email batch swept',
        expect.objectContaining({ companyEmailId: 'batch-x' }),
      )
    })

    it('leaves the batch unswept when a row cannot be written, so the next tick tries again', async () => {
      companyEmailModel.findAll.mockResolvedValueOnce([batch()])
      recipientModel.findAll.mockResolvedValueOnce([leftRow()])
      recipientModel.update.mockRejectedValueOnce(new Error('db gone'))

      await expect(service.sweepEndedBatches()).resolves.toBe(0)

      expect(companyEmailModel.update).not.toHaveBeenCalled()
      expect(logger.error).toHaveBeenCalledWith(
        'Could not settle a row an ended batch left',
        expect.objectContaining({ companyEmailId: 'batch-x' }),
      )
    })

    it('leaves the batch unswept when its rows cannot be read', async () => {
      companyEmailModel.findAll.mockResolvedValueOnce([batch()])
      recipientModel.findAll.mockRejectedValueOnce(new Error('db gone'))

      await service.sweepEndedBatches()

      expect(companyEmailModel.update).not.toHaveBeenCalled()
    })

    it('skips a batch with no end time', async () => {
      companyEmailModel.findAll.mockResolvedValueOnce([
        batch({ completedAt: null }),
      ])

      await expect(service.sweepEndedBatches()).resolves.toBe(0)
      expect(recipientModel.findAll).not.toHaveBeenCalled()
    })
  })

  describe('settleUnconfirmedRows', () => {
    const started = new Date(Date.now() - 2 * 60 * 60 * 1000)
    const cutRow = (overrides: Record<string, unknown> = {}) => ({
      id: 'row-c',
      companyEmailId: 'batch-y',
      companyId: 'c',
      companyName: 'C ehf.',
      channel: CompanyEmailChannelEnum.EMAIL,
      sendStartedAt: started,
      company: null,
      companyEmail: {
        id: 'batch-y',
        subject: 'Áminning',
        createdByUserId: 'user-9',
      },
      ...overrides,
    })

    beforeEach(() => {
      recipientModel.update.mockReset().mockResolvedValue([1])
      recipientModel.findAll.mockReset()
    })

    it('reads only cut-off rows of ended batches, past the stale window, oldest first', async () => {
      recipientModel.findAll.mockResolvedValueOnce([])
      const before = Date.now()
      await expect(service.settleUnconfirmedRows()).resolves.toBe(0)
      const after = Date.now()

      const [query] = recipientModel.findAll.mock.calls[0]
      expect(query.where.status).toBe(CompanyEmailRecipientStatusEnum.PENDING)
      const bound: Date = query.where.sendStartedAt[Op.lt]
      expect(bound.getTime()).toBeGreaterThanOrEqual(
        before - COMPANY_EMAIL_STALE_MS,
      )
      expect(bound.getTime()).toBeLessThanOrEqual(
        after - COMPANY_EMAIL_STALE_MS,
      )
      // A live batch's rows are its loop's.
      expect(query.include[0]).toMatchObject({
        as: 'companyEmail',
        required: true,
        where: {
          status: [
            CompanyEmailStatusEnum.COMPLETED,
            CompanyEmailStatusEnum.FAILED,
          ],
        },
      })
      expect(query.order).toEqual([['sendStartedAt', 'ASC']])
      expect(query.limit).toBe(200)
    })

    it('records an email row EMAIL_UNCONFIRMED, conditional on its marker, with its entry', async () => {
      recipientModel.findAll.mockResolvedValueOnce([cutRow()])

      await expect(service.settleUnconfirmedRows()).resolves.toBe(1)

      expect(recipientModel.update).toHaveBeenCalledWith(
        expect.objectContaining({
          status: CompanyEmailRecipientStatusEnum.EMAIL_UNCONFIRMED,
          error: expect.stringContaining('may have gone out'),
          sendStartedAt: null,
        }),
        {
          where: {
            id: 'row-c',
            status: CompanyEmailRecipientStatusEnum.PENDING,
            sendStartedAt: started,
          },
          transaction: null,
        },
      )
      expect(companyEventService.emitCustomEmailOutcome).toHaveBeenCalledWith(
        'c',
        expect.anything(),
        CompanyEventTypeEnum.CUSTOM_EMAIL_UNCONFIRMED,
        'batch-y',
        'Áminning',
        'user-9',
        expect.anything(),
      )
      expect(mailService.sendCustomEmail).not.toHaveBeenCalled()
    })

    it.each(CUT_OFF_LETTER_CASES)(
      'records a cut-off letter as its delivery reads: %s',
      async (_label, arrangeRead, status, eventType) => {
        arrangeRead()
        recipientModel.findAll.mockResolvedValueOnce([
          cutRow({
            companyId: MAILBOX_COMPANY,
            channel: CompanyEmailChannelEnum.MAILBOX,
          }),
        ])

        await service.settleUnconfirmedRows()

        expect(recipientModel.update).toHaveBeenCalledWith(
          expect.objectContaining({ status, sendStartedAt: null }),
          expect.anything(),
        )
        expect(companyEventService.emitCustomEmailOutcome).toHaveBeenCalledWith(
          MAILBOX_COMPANY,
          expect.anything(),
          eventType,
          'batch-y',
          'Áminning',
          'user-9',
          expect.anything(),
        )
        expect(mailboxDeliveryService.deliverToMailbox).not.toHaveBeenCalled()
      },
    )

    it('writes no entry when the row moved on first', async () => {
      recipientModel.findAll.mockResolvedValueOnce([cutRow()])
      recipientModel.update.mockResolvedValueOnce([0])

      await expect(service.settleUnconfirmedRows()).resolves.toBe(0)
      expect(companyEventService.emitCustomEmailOutcome).not.toHaveBeenCalled()
    })

    it('logs a row it cannot write and goes on to the next', async () => {
      recipientModel.findAll.mockResolvedValueOnce([
        cutRow(),
        cutRow({ id: 'row-d', companyId: 'd' }),
      ])
      recipientModel.update
        .mockRejectedValueOnce(new Error('db gone'))
        .mockResolvedValueOnce([1])

      await expect(service.settleUnconfirmedRows()).resolves.toBe(1)
      expect(logger.error).toHaveBeenCalledWith(
        'Could not settle a cut-off company message row',
        expect.objectContaining({ companyId: 'c' }),
      )
    })
  })

  describe('preview', () => {
    it('returns the body already sanitised, so the confirmation step matches what is sent', async () => {
      // The admin approves what this step renders. Echoing the raw editor state
      // back would let them sign off on markup sanitise-html strips on the way out.
      const preview = await service.preview({
        ...validDto,
        bodyHtml: '<p onclick="steal()">Halló</p><script>x()</script>',
      })

      expect(preview.bodyHtml).toBe('<p>Halló</p>')
    })
  })

  describe('send', () => {
    it('sanitises the body once, before storing it', async () => {
      await service.send(
        {
          ...validDto,
          bodyHtml: '<p onclick="steal()">Halló</p><script>x()</script>',
        },
        'user-1',
      )

      const [created] = companyEmailModel.create.mock.calls[0]
      // Stored sanitised, so the delivered mail, the timeline read-back and what
      // `preview` showed are the same bytes.
      expect(created.bodyHtml).toBe('<p>Halló</p>')
    })

    it('writes a recipient row per company, carrying the skip status', async () => {
      companyService.findMailRecipientsByIds.mockResolvedValue([
        makeCompany({ id: 'a' }),
        makeCompany({ id: 'b', quarantined: true }),
      ])

      const result = await service.send(
        { ...validDto, companyIds: ['a', 'b'] },
        'user-1',
      )

      const [rows] = recipientModel.bulkCreate.mock.calls[0]
      expect(rows).toHaveLength(2)
      expect(rows[1].status).toBe(
        CompanyEmailRecipientStatusEnum.SKIPPED_QUARANTINED,
      )
      // The counts the UI shows: queued vs excluded, and they sum to the match.
      expect(result).toEqual({
        id: 'batch-1',
        recipientCount: 1,
        mailboxCount: 0,
        skippedCount: 1,
      })
    })

    it('refuses a send that resolves to no companies at all', async () => {
      companyService.findMailRecipientsByIds.mockResolvedValue([])

      await expect(service.send(validDto, 'user-1')).rejects.toBeInstanceOf(
        BadRequestException,
      )
    })

    it('records the filter for audit but not for a company-id send', async () => {
      await service.send(validDto, 'user-1')

      const [created] = companyEmailModel.create.mock.calls[0]
      expect(created.filter).toBeNull()
      expect(created.status).toBe(CompanyEmailStatusEnum.QUEUED)
    })
  })

  describe('attachments', () => {
    const attachment = {
      key: 'doe-imports/mail-attachment/x.pdf',
      filename: 'bref.pdf',
    }

    it('fetches through the mail-attachment boundary', async () => {
      uploadService.fetchObject.mockResolvedValue(pdfBuffer(10))

      await service.send({ ...validDto, attachments: [attachment] }, 'user-1')

      // The boundary is what stops a client-supplied key being pointed at an
      // import workbook.
      expect(uploadService.fetchObject).toHaveBeenCalledWith(
        attachment.key,
        ImportUploadBoundary.MAIL_ATTACHMENT,
        expect.any(Number),
      )
    })

    it('rejects attachments whose combined size exceeds the cap', async () => {
      // The running total, not the per-file size: five files each just under the
      // per-file cap would otherwise clear it together and be rejected by SES.
      uploadService.fetchObject.mockResolvedValue(pdfBuffer(ONE_MB * 3))

      await expect(
        service.send(
          {
            ...validDto,
            attachments: [attachment, { ...attachment, filename: 'b.pdf' }],
          },
          'user-1',
        ),
      ).rejects.toBeInstanceOf(BadRequestException)

      expect(companyEmailModel.create).not.toHaveBeenCalled()
    })

    it('turns an unreadable staged object into a 400, not a queued batch', async () => {
      uploadService.fetchObject.mockRejectedValue(new Error('gone'))

      await expect(
        service.send({ ...validDto, attachments: [attachment] }, 'user-1'),
      ).rejects.toBeInstanceOf(BadRequestException)

      expect(companyEmailModel.create).not.toHaveBeenCalled()
    })

    it('deletes a discarded staged object through the mail-attachment boundary', async () => {
      await service.discardAttachment({ key: attachment.key })

      // No `error` argument — `cleanupAfter` reads that as "terminal, delete it".
      // The boundary is what makes a client-supplied key safe to pass.
      expect(uploadService.cleanupAfter).toHaveBeenCalledWith(
        attachment.key,
        ImportUploadBoundary.MAIL_ATTACHMENT,
      )
    })

    it('reports a 413 raised as a bare HttpException as "too large"', async () => {
      // A bare `HttpException`, the shape the S3 branch produces: the 413 travels
      // back through `ResultWrapper.unwrap`, which rethrows as
      // `new HttpException(message, code)`. Only local disk reads throw the subclass.
      uploadService.fetchObject.mockRejectedValue(
        new HttpException('too big', HttpStatus.PAYLOAD_TOO_LARGE),
      )

      await expect(
        service.send({ ...validDto, attachments: [attachment] }, 'user-1'),
      ).rejects.toThrow(/total limit/)

      expect(companyEmailModel.create).not.toHaveBeenCalled()
    })

    it('refuses more than the maximum attachment count at preview', async () => {
      // The cap belongs on the composing step: reaching it at send means the admin
      // has already cleared the confirmation.
      await expect(
        service.preview({
          ...validDto,
          attachments: Array.from({ length: 6 }, (_, i) => ({
            ...attachment,
            filename: `b${i}.pdf`,
          })),
        }),
      ).rejects.toBeInstanceOf(BadRequestException)

      expect(uploadService.fetchObject).not.toHaveBeenCalled()
    })
  })

  describe('delivery', () => {
    /** A recipient row with a spy-able `update`, as the loop sees it. */
    const makeRow = (overrides: Record<string, unknown> = {}) => {
      const row = {
        companyId: 'company-1',
        companyName: 'Fyrirtæki ehf.',
        email: 'skra@fyrirtaeki.is',
        status: CompanyEmailRecipientStatusEnum.PENDING,
        channel: CompanyEmailChannelEnum.EMAIL,
        // Joined in `deliver`, and the value the timeline event is recorded under.
        company: { id: 'company-1', status: CompanyStatusEnum.ACTIVE },
        update: jest.fn(),
        ...overrides,
      }
      row.update.mockImplementation(async (values: Record<string, unknown>) => {
        Object.assign(row, values)
        return row
      })
      return row
    }

    it('marks a delivered recipient SENT and records it on the timeline', async () => {
      const row = makeRow()
      recipientModel.findAll.mockResolvedValue([row])

      // No ambient CLS transaction in a unit test, so `runAfterCommit` runs the
      // work inline — which is exactly the fallback it documents.
      await service.send(validDto, 'user-1')

      expect(mailService.sendCustomEmail).toHaveBeenCalledWith(
        'skra@fyrirtaeki.is',
        'Áminning',
        '<p>Halló</p>',
        [],
      )
      expect(row.update).toHaveBeenCalledWith(
        expect.objectContaining({
          status: CompanyEmailRecipientStatusEnum.SENT,
          error: null,
        }),
      )
      expect(companyEventService.emitCustomEmailOutcome).toHaveBeenCalledWith(
        'company-1',
        expect.anything(),
        CompanyEventTypeEnum.CUSTOM_EMAIL_SENT,
        'batch-1',
        'Áminning',
        // The reviewer who sent it, so the timeline can name them.
        'user-1',
        'sent í tölvupósti',
      )
    })

    describe('the copy to the sender', () => {
      /** A queued batch that also carries a copy address. */
      const queuedWithCopy = (copySentAt: Date | null = null) => {
        companyEmailModel.findOne.mockResolvedValue({
          status: CompanyEmailStatusEnum.QUEUED,
          copyToEmail: 'disa@jafnretti.is',
          copySentAt,
        })
      }

      it('sends exactly one copy however many recipients the batch has', async () => {
        // A per-message BCC on a send aimed at the register would put ~1700
        // identical copies in one inbox.
        queuedWithCopy()
        recipientModel.findAll.mockResolvedValue([
          makeRow({ companyId: 'a', email: 'a@x.is' }),
          makeRow({ companyId: 'b', email: 'b@x.is' }),
          makeRow({ companyId: 'c', email: 'c@x.is' }),
        ])

        await service.send(
          { ...validDto, copyToEmail: 'disa@jafnretti.is' },
          'user-1',
        )

        const copies = mailService.sendCustomEmail.mock.calls.filter(
          ([to]) => to === 'disa@jafnretti.is',
        )
        expect(copies).toHaveLength(1)
        // Identical to what the companies receive, not a paraphrase of it.
        expect(copies[0].slice(1, 3)).toEqual(['Áminning', '<p>Halló</p>'])
      })

      it('stores the copy address on the batch', async () => {
        await service.send(
          { ...validDto, copyToEmail: '  disa@jafnretti.is  ' },
          'user-1',
        )

        expect(companyEmailModel.create).toHaveBeenCalledWith(
          expect.objectContaining({ copyToEmail: 'disa@jafnretti.is' }),
        )
      })

      it('records when the copy went out, so a resume cannot send a second', async () => {
        queuedWithCopy()
        recipientModel.findAll.mockResolvedValue([makeRow()])

        await service.send(
          { ...validDto, copyToEmail: 'disa@jafnretti.is' },
          'user-1',
        )

        expect(companyEmailModel.update).toHaveBeenCalledWith(
          expect.objectContaining({ copySentAt: expect.any(Date) }),
          { where: { id: 'batch-1' } },
        )
      })

      it('does not repeat the copy on a resumed batch', async () => {
        companyEmailModel.findOne.mockResolvedValue({
          status: CompanyEmailStatusEnum.SENDING,
          copyToEmail: 'disa@jafnretti.is',
          copySentAt: new Date(),
        })
        recipientModel.findAll.mockResolvedValue([makeRow()])

        await service.send(
          { ...validDto, copyToEmail: 'disa@jafnretti.is' },
          'user-1',
        )

        expect(mailService.sendCustomEmail).not.toHaveBeenCalledWith(
          'disa@jafnretti.is',
          expect.anything(),
          expect.anything(),
          expect.anything(),
        )
      })

      it('completes the batch even when the copy cannot be sent', async () => {
        // Mail that reached the companies must not be recorded as a failed batch
        // because the sender's copy did not go.
        queuedWithCopy()
        recipientModel.findAll.mockResolvedValue([makeRow()])
        mailService.sendCustomEmail.mockImplementation(async (to: string) =>
          to === 'disa@jafnretti.is'
            ? { ok: false, error: 'SES sagði nei' }
            : { ok: true },
        )

        await service.send(
          { ...validDto, copyToEmail: 'disa@jafnretti.is' },
          'user-1',
        )

        expect(companyEmailModel.update).toHaveBeenCalledWith(
          expect.objectContaining({
            status: CompanyEmailStatusEnum.COMPLETED,
          }),
          { where: expect.objectContaining({ id: 'batch-1' }) },
        )
        // Left null on a failure, which is what lets a resume try again.
        expect(companyEmailModel.update).not.toHaveBeenCalledWith(
          expect.objectContaining({ copySentAt: expect.any(Date) }),
          expect.anything(),
        )
      })

      it('writes no recipient row and no timeline entry for the copy', async () => {
        // It belongs to no company: counting it among the companies mailed would
        // misstate the send.
        queuedWithCopy()
        recipientModel.findAll.mockResolvedValue([makeRow()])

        await service.send(
          { ...validDto, copyToEmail: 'disa@jafnretti.is' },
          'user-1',
        )

        expect(recipientModel.bulkCreate).toHaveBeenCalledWith([
          expect.objectContaining({ email: 'skra@fyrirtaeki.is' }),
        ])
        expect(
          companyEventService.emitCustomEmailOutcome,
        ).toHaveBeenCalledTimes(1)
      })

      it('rejects a copy address that is not a single address', async () => {
        await expect(
          service.preview({ ...validDto, copyToEmail: 'a@x.is, b@y.is' }),
        ).rejects.toBeInstanceOf(BadRequestException)
      })
    })

    it("records the event under the company's own register status", async () => {
      // Nothing constrains a send to ACTIVE companies, and `company_event.status`
      // is NOT NULL on an immutable table — a constant here would be a false row.
      recipientModel.findAll.mockResolvedValue([
        makeRow({
          company: { id: 'company-1', status: CompanyStatusEnum.INACTIVE },
        }),
      ])

      await service.send(validDto, 'user-1')

      expect(companyEventService.emitCustomEmailOutcome).toHaveBeenCalledWith(
        'company-1',
        CompanyStatusEnum.INACTIVE,
        CompanyEventTypeEnum.CUSTOM_EMAIL_SENT,
        'batch-1',
        'Áminning',
        'user-1',
        'sent í tölvupósti',
      )
    })

    it('records a failed send without stopping the batch', async () => {
      // One bad address must not cost the other 1699 companies their message.
      const rows = [makeRow({ companyId: 'a' }), makeRow({ companyId: 'b' })]
      recipientModel.findAll.mockResolvedValue(rows)
      mailService.sendCustomEmail
        .mockResolvedValueOnce({ ok: false, error: 'SES rejected' })
        .mockResolvedValueOnce({ ok: true })

      await service.send(validDto, 'user-1')

      expect(rows[0].update).toHaveBeenCalledWith(
        expect.objectContaining({
          status: CompanyEmailRecipientStatusEnum.FAILED,
          error: 'SES rejected',
        }),
      )
      expect(rows[1].update).toHaveBeenCalledWith(
        expect.objectContaining({
          status: CompanyEmailRecipientStatusEnum.SENT,
        }),
      )
      expect(companyEmailModel.update).toHaveBeenCalledWith(
        expect.objectContaining({ status: CompanyEmailStatusEnum.COMPLETED }),
        expect.anything(),
      )
    })

    it("keeps the transport's own wording off the timeline", async () => {
      // The raw SES text names regions, verified identities and AWS error codes.
      // It belongs on the row and in the log, not in front of a reviewer.
      const row = makeRow()
      recipientModel.findAll.mockResolvedValue([row])
      mailService.sendCustomEmail.mockResolvedValue({
        ok: false,
        error:
          'Email address is not verified. The following identities failed the check in region EU-WEST-1: skra@fyrirtaeki.is',
      })

      await service.send(validDto, 'user-1')

      expect(row.update).toHaveBeenCalledWith(
        expect.objectContaining({
          error: expect.stringContaining('EU-WEST-1'),
        }),
      )
      expect(companyEventService.emitCustomEmailOutcome).toHaveBeenCalledWith(
        'company-1',
        expect.anything(),
        CompanyEventTypeEnum.CUSTOM_EMAIL_FAILED,
        'batch-1',
        'Áminning',
        'user-1',
        'netfangið var ekki samþykkt',
      )
    })

    it('falls back to a generic reason for an unrecognised failure', async () => {
      // Echoing an unmatched message back would put exactly what the mapping
      // exists to keep out on the timeline, on the one path nobody anticipated.
      const row = makeRow()
      recipientModel.findAll.mockResolvedValue([row])
      mailService.sendCustomEmail.mockResolvedValue({
        ok: false,
        error: 'SignatureDoesNotMatch: request signature we calculated differs',
      })

      await service.send(validDto, 'user-1')

      expect(companyEventService.emitCustomEmailOutcome).toHaveBeenCalledWith(
        'company-1',
        expect.anything(),
        CompanyEventTypeEnum.CUSTOM_EMAIL_FAILED,
        'batch-1',
        'Áminning',
        'user-1',
        'óþekkt villa hjá póstþjónustu',
      )
    })

    it('records a skipped company on its timeline without attempting a send', async () => {
      // Nothing else writes the skip — the resolve step only sets the row's
      // status. An early return here left CUSTOM_EMAIL_SKIPPED unreachable.
      const row = makeRow({
        status: CompanyEmailRecipientStatusEnum.SKIPPED_QUARANTINED,
      })
      recipientModel.findAll.mockResolvedValue([row])

      await service.send(validDto, 'user-1')

      expect(mailService.sendCustomEmail).not.toHaveBeenCalled()
      // Nothing to update — the row is already in its final state.
      expect(row.update).not.toHaveBeenCalled()
      expect(companyEventService.emitCustomEmailOutcome).toHaveBeenCalledWith(
        'company-1',
        expect.anything(),
        CompanyEventTypeEnum.CUSTOM_EMAIL_SKIPPED,
        'batch-1',
        'Áminning',
        'user-1',
        'fyrirtæki í sóttkví',
      )
    })

    it('does not re-record a skip when resuming a batch already in SENDING', async () => {
      // A container that died mid-send leaves the batch in SENDING. Re-walking it
      // must not double every skip entry the first run wrote.
      companyEmailModel.findOne.mockResolvedValue({
        status: CompanyEmailStatusEnum.SENDING,
      })
      recipientModel.findAll.mockResolvedValue([
        makeRow({ status: CompanyEmailRecipientStatusEnum.SKIPPED_NO_EMAIL }),
      ])

      await service.send(validDto, 'user-1')

      expect(companyEventService.emitCustomEmailOutcome).not.toHaveBeenCalled()
    })

    it('marks the batch FAILED when the loop itself faults', async () => {
      // A database fault, not one recipient's — abort rather than walk another
      // 1699 rows writing updates that will never commit.
      recipientModel.findAll.mockRejectedValue(new Error('connection lost'))

      await service.send(validDto, 'user-1')

      expect(companyEmailModel.update).toHaveBeenCalledWith(
        expect.objectContaining({ status: CompanyEmailStatusEnum.FAILED }),
        expect.anything(),
      )
      expect(logger.error).toHaveBeenCalled()
    })

    it('fails the rows an aborted batch left PENDING, each with its timeline entry', async () => {
      const leftover = makeRow({ id: 'row-a', companyId: 'a' })
      companyEmailModel.update.mockResolvedValue([1])
      recipientModel.update.mockResolvedValue([1])
      recipientModel.findAll
        .mockRejectedValueOnce(new Error('connection lost'))
        .mockResolvedValueOnce([leftover])

      await service.send(validDto, 'user-1')

      const untouched = {
        status: CompanyEmailRecipientStatusEnum.PENDING,
        updatedAt: { [Op.lte]: expect.any(Date) },
      }
      expect(recipientModel.findAll).toHaveBeenLastCalledWith(
        expect.objectContaining({
          where: { companyEmailId: expect.any(String), ...untouched },
        }),
      )
      // Conditional on PENDING and untouched since the batch ended, so a row
      // a retry claimed the moment it ended is not written back to FAILED.
      expect(recipientModel.update).toHaveBeenCalledWith(
        expect.objectContaining({
          status: CompanyEmailRecipientStatusEnum.FAILED,
        }),
        { where: { id: 'row-a', ...untouched }, transaction: null },
      )
      const end = companyEmailModel.update.mock.calls.find(
        ([values]) => values.status === CompanyEmailStatusEnum.FAILED,
      )
      expect(
        recipientModel.update.mock.calls[0][1].where.updatedAt[Op.lte],
      ).toBe(end?.[0].completedAt)
      expect(companyEventService.emitCustomEmailOutcome).toHaveBeenCalledWith(
        'a',
        expect.anything(),
        CompanyEventTypeEnum.CUSTOM_EMAIL_FAILED,
        expect.anything(),
        expect.anything(),
        'user-1',
        expect.anything(),
      )
    })

    it('emits nothing for a leftover row a retry already took', async () => {
      companyEmailModel.update.mockResolvedValue([1])
      recipientModel.update.mockResolvedValue([0])
      recipientModel.findAll
        .mockRejectedValueOnce(new Error('connection lost'))
        .mockResolvedValueOnce([makeRow({ companyId: 'a' })])

      await service.send(validDto, 'user-1')

      expect(companyEventService.emitCustomEmailOutcome).not.toHaveBeenCalled()
    })

    it('records the outcome of the row whose write the fault interrupted, rather than fail it', async () => {
      // The email went out; the write after it threw. Sweeping it to FAILED
      // would offer "Reyna aftur" and send it twice.
      const row = makeRow({ id: 'row-a', companyId: 'a' })
      row.update
        .mockResolvedValueOnce(undefined) // the send marker
        .mockRejectedValue(new Error('connection reset'))
      companyEmailModel.update.mockResolvedValue([1])
      recipientModel.update.mockResolvedValue([1])
      recipientModel.findAll
        .mockResolvedValueOnce([row])
        .mockResolvedValueOnce([])

      await service.send(validDto, 'user-1')

      expect(row.update).toHaveBeenNthCalledWith(1, {
        sendStartedAt: expect.any(Date),
      })
      expect(mailService.sendCustomEmail).toHaveBeenCalledTimes(1)
      expect(recipientModel.update).toHaveBeenCalledWith(
        {
          status: CompanyEmailRecipientStatusEnum.SENT,
          channel: CompanyEmailChannelEnum.EMAIL,
          error: null,
          sentAt: expect.any(Date),
          sendStartedAt: null,
        },
        {
          where: {
            id: 'row-a',
            status: CompanyEmailRecipientStatusEnum.PENDING,
          },
          transaction: null,
        },
      )
      expect(companyEventService.emitCustomEmailOutcome).toHaveBeenCalledWith(
        'a',
        expect.anything(),
        CompanyEventTypeEnum.CUSTOM_EMAIL_SENT,
        expect.anything(),
        expect.anything(),
        'user-1',
        expect.anything(),
      )
      expect(companyEventService.emitCustomEmailOutcome).toHaveBeenCalledTimes(
        1,
      )
    })

    it('writes the entry when the first write landed and only its reply was lost', async () => {
      // The rewrite changes nothing because the row already holds the
      // outcome: read it back, and only the timeline entry is missing.
      const row = makeRow({ id: 'row-a', companyId: 'a' })
      row.update
        .mockResolvedValueOnce(undefined)
        .mockRejectedValue(new Error('connection reset'))
      companyEmailModel.update.mockResolvedValue([1])
      recipientModel.update.mockResolvedValueOnce([0]).mockResolvedValue([1])
      recipientModel.findOne.mockResolvedValueOnce({
        status: CompanyEmailRecipientStatusEnum.SENT,
      })
      recipientModel.findAll
        .mockResolvedValueOnce([row])
        .mockResolvedValueOnce([])

      await service.send(validDto, 'user-1')

      expect(recipientModel.findOne).toHaveBeenCalledWith({
        where: { id: 'row-a' },
        attributes: ['status'],
        transaction: null,
      })
      expect(companyEventService.emitCustomEmailOutcome).toHaveBeenCalledWith(
        'a',
        expect.anything(),
        CompanyEventTypeEnum.CUSTOM_EMAIL_SENT,
        expect.anything(),
        expect.anything(),
        'user-1',
        expect.anything(),
      )
    })

    it('writes no entry when the row holds another outcome by the time it is read back', async () => {
      const row = makeRow({ id: 'row-a', companyId: 'a' })
      row.update
        .mockResolvedValueOnce(undefined)
        .mockRejectedValue(new Error('connection reset'))
      companyEmailModel.update.mockResolvedValue([1])
      recipientModel.update.mockResolvedValueOnce([0]).mockResolvedValue([1])
      recipientModel.findOne.mockResolvedValueOnce({
        status: CompanyEmailRecipientStatusEnum.FAILED,
      })
      recipientModel.findAll
        .mockResolvedValueOnce([row])
        .mockResolvedValueOnce([])

      await service.send(validDto, 'user-1')

      expect(companyEventService.emitCustomEmailOutcome).not.toHaveBeenCalled()
      expect(logger.warn).toHaveBeenCalledWith(
        expect.stringContaining('held another outcome'),
        expect.objectContaining({
          recipientId: 'row-a',
          outcome: CompanyEmailRecipientStatusEnum.SENT,
          found: CompanyEmailRecipientStatusEnum.FAILED,
        }),
      )
    })

    it('records the row unconfirmed, not FAILED, when its outcome cannot be written again', async () => {
      // Its send marker is still on the row, so the end sweep reads it as
      // cut off: never offered again.
      const row = makeRow({ id: 'row-a', companyId: 'a' })
      row.update
        .mockResolvedValueOnce(undefined)
        .mockRejectedValue(new Error('connection reset'))
      companyEmailModel.update.mockResolvedValue([1])
      recipientModel.update
        .mockRejectedValueOnce(new Error('still down'))
        .mockResolvedValue([1])
      recipientModel.findAll
        .mockResolvedValueOnce([row])
        .mockResolvedValueOnce([{ ...row, sendStartedAt: new Date() }])

      await service.send(validDto, 'user-1')

      expect(logger.error).toHaveBeenCalledWith(
        expect.stringContaining('outcome could not be recorded'),
        expect.objectContaining({
          recipientId: 'row-a',
          outcome: CompanyEmailRecipientStatusEnum.SENT,
        }),
      )
      expect(recipientModel.update).toHaveBeenLastCalledWith(
        expect.objectContaining({
          status: CompanyEmailRecipientStatusEnum.EMAIL_UNCONFIRMED,
          error: expect.stringContaining('may have gone out'),
          sendStartedAt: null,
        }),
        expect.objectContaining({
          where: expect.objectContaining({ id: 'row-a' }),
        }),
      )
      expect(companyEventService.emitCustomEmailOutcome).toHaveBeenCalledWith(
        'a',
        expect.anything(),
        CompanyEventTypeEnum.CUSTOM_EMAIL_UNCONFIRMED,
        expect.anything(),
        expect.anything(),
        'user-1',
        expect.anything(),
      )
    })

    it('fails the row in flight with the rest when its delivery threw before any outcome', async () => {
      // Nothing was sent: the send itself threw, not the write after it.
      const row = makeRow({ id: 'row-a', companyId: 'a' })
      mailService.sendCustomEmail.mockRejectedValue(new Error('pool closed'))
      companyEmailModel.update.mockResolvedValue([1])
      recipientModel.update.mockResolvedValue([1])
      recipientModel.findAll
        .mockResolvedValueOnce([row])
        .mockResolvedValueOnce([row])

      await service.send(validDto, 'user-1')

      // Its marker is cleared: the send threw, so nothing went out.
      expect(row.update).toHaveBeenLastCalledWith({ sendStartedAt: null })
      expect(recipientModel.update).toHaveBeenCalledWith(
        expect.objectContaining({
          status: CompanyEmailRecipientStatusEnum.FAILED,
        }),
        expect.objectContaining({
          where: expect.objectContaining({ id: 'row-a' }),
        }),
      )
    })

    it('logs a send marker it cannot clear after a thrown delivery, and still ends the batch', async () => {
      const row = makeRow({ id: 'row-a', companyId: 'a' })
      row.update
        .mockResolvedValueOnce(undefined)
        .mockRejectedValueOnce(new Error('db gone'))
      mailService.sendCustomEmail.mockRejectedValue(new Error('pool closed'))
      companyEmailModel.update.mockResolvedValue([1])
      recipientModel.update.mockResolvedValue([1])
      recipientModel.findAll
        .mockResolvedValueOnce([row])
        .mockResolvedValueOnce([])

      await service.send(validDto, 'user-1')

      expect(logger.warn).toHaveBeenCalledWith(
        'Could not clear a company message send marker',
        expect.objectContaining({ recipientId: 'row-a' }),
      )
      expect(companyEmailModel.update).toHaveBeenCalledWith(
        expect.objectContaining({ status: CompanyEmailStatusEnum.FAILED }),
        expect.anything(),
      )
    })

    it('forgets a delivered row once the next one starts, so a fault between rows sweeps the rest', async () => {
      // row-a is delivered and written; the fault is the heartbeat before
      // row-b. Nothing is in flight, so nothing is written again.
      companyService.findMailRecipientsByIds.mockResolvedValue([
        makeCompany({ id: 'a' }),
        makeCompany({ id: 'b' }),
      ])
      const a = makeRow({ id: 'row-a', companyId: 'a' })
      const b = makeRow({ id: 'row-b', companyId: 'b' })
      let failHeartbeat = false
      a.update.mockImplementation(async () => {
        failHeartbeat = true
      })
      companyEmailModel.update.mockImplementation(async (values) => {
        if (values.status === CompanyEmailStatusEnum.FAILED) return [1]
        if (failHeartbeat) throw new Error('connection lost')
        return [1]
      })
      recipientModel.update.mockResolvedValue([1])
      recipientModel.findAll
        .mockResolvedValueOnce([a, b])
        .mockResolvedValueOnce([b])

      await service.send(validDto, 'user-1')

      expect(mailService.sendCustomEmail).toHaveBeenCalledTimes(1)
      // A rewrite is conditional on PENDING alone; the sweep's writes also
      // bound `updatedAt`.
      const rewritten = recipientModel.update.mock.calls.filter(
        ([, options]) => !('updatedAt' in options.where),
      )
      expect(rewritten).toEqual([])
      expect(recipientModel.update).toHaveBeenCalledWith(
        expect.objectContaining({
          status: CompanyEmailRecipientStatusEnum.FAILED,
        }),
        expect.objectContaining({
          where: expect.objectContaining({ id: 'row-b' }),
        }),
      )
    })

    it('leaves the rows alone when another run took the aborted batch over', async () => {
      companyEmailModel.update.mockImplementation(async (values) =>
        values.status === CompanyEmailStatusEnum.FAILED ? [0] : [1],
      )
      recipientModel.findAll.mockRejectedValueOnce(new Error('connection lost'))

      await service.send(validDto, 'user-1')

      // Only the loop's own read: no sweep of rows the other run is walking.
      expect(recipientModel.findAll).toHaveBeenCalledTimes(1)
    })

    it('keeps delivering when a timeline write fails', async () => {
      const rows = [makeRow({ companyId: 'a' }), makeRow({ companyId: 'b' })]
      recipientModel.findAll.mockResolvedValue(rows)
      companyEventService.emitCustomEmailOutcome.mockRejectedValueOnce(
        new Error('event write failed'),
      )

      await service.send(validDto, 'user-1')

      // The mail is already out; losing one audit line must not abort a batch that
      // is still delivering.
      expect(mailService.sendCustomEmail).toHaveBeenCalledTimes(2)
      expect(companyEmailModel.update).toHaveBeenCalledWith(
        expect.objectContaining({ status: CompanyEmailStatusEnum.COMPLETED }),
        expect.anything(),
      )
    })
  })

  describe('attachment archiving', () => {
    const originalBucket = process.env.AWS_DOE_COMPANY_FILES_BUCKET

    afterEach(() => {
      if (originalBucket === undefined) {
        delete process.env.AWS_DOE_COMPANY_FILES_BUCKET
      } else {
        process.env.AWS_DOE_COMPANY_FILES_BUCKET = originalBucket
      }
    })

    const makeAttachmentRow = (overrides: Record<string, unknown> = {}) => {
      const row = {
        filename: 'bref.pdf',
        s3Key: 'doe-imports/mail-attachment/x.pdf',
        archived: false,
        update: jest.fn(),
        ...overrides,
      }
      row.update.mockImplementation(async (values: Record<string, unknown>) => {
        Object.assign(row, values)
        return row
      })
      return row
    }

    it('moves the file to the company-files bucket under the batch prefix', async () => {
      process.env.AWS_DOE_COMPANY_FILES_BUCKET = 'doe-company-files'
      uploadService.fetchObject.mockResolvedValue(pdfBuffer(10))
      aws.uploadObject.mockResolvedValue(ResultWrapper.ok('ok'))
      const row = makeAttachmentRow()
      attachmentModel.findAll.mockResolvedValue([row])

      await service.send(
        {
          ...validDto,
          attachments: [
            { key: 'doe-imports/mail-attachment/x.pdf', filename: 'bref.pdf' },
          ],
        },
        'user-1',
      )

      // One copy per BATCH, not per recipient — a company-keyed archive would write
      // the same file once per company.
      expect(aws.uploadObject).toHaveBeenCalledWith(
        'doe-company-files',
        // The staged basename, not `filename`: server generated, so unique.
        'company-emails/batch-1/x.pdf',
        'bref.pdf',
        expect.any(Buffer),
      )
      expect(row.archived).toBe(true)
      // The STAGING key, not the archive key it was just updated to: `row.update`
      // mutates `s3Key` in place, and a key outside the mail-attachment prefix is
      // refused by the boundary check.
      expect(uploadService.cleanupAfter).toHaveBeenCalledWith(
        'doe-imports/mail-attachment/x.pdf',
        ImportUploadBoundary.MAIL_ATTACHMENT,
      )
    })

    it('keeps the staged object when no archive bucket is configured', async () => {
      // AWS_DOE_COMPANY_FILES_BUCKET is optional and not provisioned. Deleting the
      // staged object with nowhere to have put it would destroy the only copy.
      delete process.env.AWS_DOE_COMPANY_FILES_BUCKET
      uploadService.fetchObject.mockResolvedValue(pdfBuffer(10))
      attachmentModel.findAll.mockResolvedValue([makeAttachmentRow()])

      await service.send(
        {
          ...validDto,
          attachments: [
            { key: 'doe-imports/mail-attachment/x.pdf', filename: 'bref.pdf' },
          ],
        },
        'user-1',
      )

      expect(aws.uploadObject).not.toHaveBeenCalled()
      expect(uploadService.cleanupAfter).not.toHaveBeenCalled()
      expect(logger.warn).toHaveBeenCalled()
    })

    it('gives two attachments sharing a filename separate archive keys', async () => {
      // Nothing stops an admin attaching two files with the same name. Keying the
      // archive by `filename` would leave the second overwriting the first.
      process.env.AWS_DOE_COMPANY_FILES_BUCKET = 'doe-company-files'
      uploadService.fetchObject.mockResolvedValue(pdfBuffer(10))
      aws.uploadObject.mockResolvedValue(ResultWrapper.ok('ok'))
      attachmentModel.findAll.mockResolvedValue([
        makeAttachmentRow({ s3Key: 'doe-imports/mail-attachment/a.pdf' }),
        makeAttachmentRow({ s3Key: 'doe-imports/mail-attachment/b.pdf' }),
      ])

      await service.send(
        {
          ...validDto,
          attachments: [
            { key: 'doe-imports/mail-attachment/a.pdf', filename: 'bref.pdf' },
            { key: 'doe-imports/mail-attachment/b.pdf', filename: 'bref.pdf' },
          ],
        },
        'user-1',
      )

      const keys = aws.uploadObject.mock.calls.map(([, key]) => key)
      expect(keys).toEqual([
        'company-emails/batch-1/a.pdf',
        'company-emails/batch-1/b.pdf',
      ])
    })

    it('logs an archiving fault after a completed batch, and leaves it COMPLETED', async () => {
      attachmentModel.findAll.mockRejectedValue(new Error('bucket gone'))

      await service.send(validDto, 'user-1')

      expect(logger.warn).toHaveBeenCalledWith(
        'Could not archive company email attachments',
        expect.objectContaining({ errorMessage: 'bucket gone' }),
      )
      expect(companyEmailModel.update).not.toHaveBeenCalledWith(
        expect.objectContaining({ status: CompanyEmailStatusEnum.FAILED }),
        expect.anything(),
      )
    })

    it('still archives when the batch aborts', async () => {
      // An aborted batch has usually already sent to some recipients, so its
      // attachments belong in the audit record too.
      process.env.AWS_DOE_COMPANY_FILES_BUCKET = 'doe-company-files'
      uploadService.fetchObject.mockResolvedValue(pdfBuffer(10))
      aws.uploadObject.mockResolvedValue(ResultWrapper.ok('ok'))
      attachmentModel.findAll.mockResolvedValue([makeAttachmentRow()])
      recipientModel.findAll.mockRejectedValue(new Error('connection lost'))

      await service.send(
        {
          ...validDto,
          attachments: [
            { key: 'doe-imports/mail-attachment/x.pdf', filename: 'bref.pdf' },
          ],
        },
        'user-1',
      )

      expect(companyEmailModel.update).toHaveBeenCalledWith(
        expect.objectContaining({ status: CompanyEmailStatusEnum.FAILED }),
        expect.anything(),
      )
      expect(uploadService.cleanupAfter).toHaveBeenCalledWith(
        'doe-imports/mail-attachment/x.pdf',
        ImportUploadBoundary.MAIL_ATTACHMENT,
      )
    })

    it('strips characters that would break out of the Content-Disposition header', async () => {
      process.env.AWS_DOE_COMPANY_FILES_BUCKET = 'doe-company-files'
      uploadService.fetchObject.mockResolvedValue(pdfBuffer(10))
      aws.uploadObject.mockResolvedValue(ResultWrapper.ok('ok'))
      attachmentModel.findAll.mockResolvedValue([
        makeAttachmentRow({ filename: '../a"b.pdf' }),
      ])

      await service.send(
        {
          ...validDto,
          attachments: [
            {
              key: 'doe-imports/mail-attachment/x.pdf',
              filename: '../a"b.pdf',
            },
          ],
        },
        'user-1',
      )

      // `uploadObject` interpolates this into `inline; filename="…"` unescaped.
      const [, key, headerName] = aws.uploadObject.mock.calls[0]
      expect(key).toBe('company-emails/batch-1/x.pdf')
      expect(headerName).toBe('..ab.pdf')
    })
  })

  describe('island.is mailbox', () => {
    const mailboxDto = {
      ...validDto,
      channel: CompanyEmailChannelEnum.MAILBOX,
    }

    const openMailbox = () => {
      mailboxOpen.everyone = null
      mailboxOpen.allows.mockReturnValue(true)
    }

    const makeMailboxRow = (overrides: Record<string, unknown> = {}) => {
      const row = {
        companyId: '0b1c9f5e-6a43-4c1e-9d2f-1f2a3b4c5d6e',
        companyName: 'Fyrirtæki ehf.',
        email: null as string | null,
        error: null as string | null,
        status: CompanyEmailRecipientStatusEnum.PENDING,
        channel: CompanyEmailChannelEnum.MAILBOX,
        company: { id: 'company-1', status: CompanyStatusEnum.ACTIVE },
        update: jest.fn(),
        ...overrides,
      }
      row.update.mockImplementation(async (values: Record<string, unknown>) => {
        Object.assign(row, values)
        return row
      })
      return row
    }

    const batchId = '7d2e8c1a-3b4f-4a5e-8c9d-0e1f2a3b4c5d'

    beforeEach(() => {
      companyEmailModel.create.mockResolvedValue({ id: batchId })
      // A mailbox send needs an open mailbox to queue anything at all.
      openMailbox()
    })

    it('routes a company to the mailbox when it is open, even without an address', async () => {
      openMailbox()
      companyService.findMailRecipientsByIds.mockResolvedValue([
        makeCompany({ email: null }),
      ])

      const preview = await service.preview(mailboxDto)

      expect(mailboxOpen.allows).toHaveBeenCalledWith('5501234567')
      expect(preview.recipientCount).toBe(1)
      expect(preview.skippedCount).toBe(0)
      expect(preview.recipients[0].channel).toBe(
        CompanyEmailChannelEnum.MAILBOX,
      )
    })

    it('skips a company whose mailbox is closed, and does not email it instead', async () => {
      mailboxOpen.allows.mockReturnValue(false)
      companyService.findMailRecipientsByIds.mockResolvedValue([
        makeCompany({ email: 'skra@fyrirtaeki.is' }),
      ])

      const preview = await service.preview(mailboxDto)

      expect(preview.recipientCount).toBe(0)
      expect(preview.skipped[0].reason).toBe(
        CompanyEmailRecipientStatusEnum.SKIPPED_MAILBOX_CLOSED,
      )
    })

    it('emails a company on an email send, even with its mailbox open', async () => {
      openMailbox()

      const preview = await service.preview(validDto)

      expect(preview.recipients[0]).toMatchObject({
        email: 'skra@fyrirtaeki.is',
        channel: CompanyEmailChannelEnum.EMAIL,
      })
    })

    it('never routes a quarantined company to the mailbox', async () => {
      openMailbox()
      companyService.findMailRecipientsByIds.mockResolvedValue([
        makeCompany({ quarantined: true }),
      ])

      const preview = await service.preview(mailboxDto)

      expect(preview.skipped[0].reason).toBe(
        CompanyEmailRecipientStatusEnum.SKIPPED_QUARANTINED,
      )
    })

    it('delivers a MAILBOX row through One with a key built from the batch', async () => {
      const row = makeMailboxRow()
      recipientModel.findAll.mockResolvedValue([row])
      mailboxDeliveryService.deliverToMailbox.mockResolvedValue({
        status: 'SENT',
        deliveryId: 'd-1',
        islandIsDocumentId: null,
        sentAt: new Date(),
        alreadySent: false,
      })

      await service.send(mailboxDto, 'user-1')

      expect(mailboxDeliveryService.deliverToMailbox).toHaveBeenCalledWith(
        expect.objectContaining({
          kind: 'COMPANY_MESSAGE',
          companyId: row.companyId,
          subject: mailboxDto.subject,
          idempotencyKey: `mailbox-delivery:v1:COMPANY_MESSAGE:${row.companyId}:${batchId.toUpperCase()}`,
        }),
      )
      expect(mailService.sendCustomEmail).not.toHaveBeenCalled()
      expect(row.status).toBe(CompanyEmailRecipientStatusEnum.SENT)
      expect(row.channel).toBe(CompanyEmailChannelEnum.MAILBOX)
      expect(companyEventService.emitCustomEmailOutcome).toHaveBeenCalledWith(
        row.companyId,
        CompanyStatusEnum.ACTIVE,
        CompanyEventTypeEnum.CUSTOM_EMAIL_SENT,
        batchId,
        mailboxDto.subject,
        'user-1',
        'sent í stafrænt pósthólf á island.is',
      )
    })

    it('renders the letter with the PDF attachments merged in', async () => {
      const row = makeMailboxRow()
      recipientModel.findAll.mockResolvedValue([row])
      uploadService.fetchObject.mockResolvedValue(pdfBuffer(10))
      let rendered: Promise<Buffer> | undefined
      mailboxDeliveryService.deliverToMailbox.mockImplementation(
        async (input: { pdf: () => Promise<Buffer> }) => {
          rendered = input.pdf()
          return { status: 'SENT', deliveryId: 'd-1' }
        },
      )

      await service.send(
        {
          ...mailboxDto,
          attachments: [
            {
              key: 'doe-imports/mail-attachment/x.pdf',
              filename: 'innkollun.pdf',
            },
          ],
        },
        'user-1',
      )
      await rendered

      const [html] = pdfRenderService.renderHtml.mock.calls[0]
      expect(html).toContain('Fyrirtæki ehf.')
      expect(html).toContain('<p>Halló</p>')
      expect(html).toContain('Fylgiskjöl: innkollun.pdf')
      expect(mergePdfs).toHaveBeenLastCalledWith([
        Buffer.from('%PDF-letter'),
        pdfBuffer(10),
      ])
    })

    it.each(['DISABLED', 'UNCONFIGURED'])(
      'fails the row, without email, when the mailbox answers %s',
      async (status) => {
        // Switched off after the batch was resolved: the admin chose the
        // mailbox, so the stored address is not used instead.
        const row = makeMailboxRow({ email: 'skra@fyrirtaeki.is' })
        recipientModel.findAll.mockResolvedValue([row])
        mailboxDeliveryService.deliverToMailbox.mockResolvedValue({
          status,
          kind: 'COMPANY_MESSAGE',
        })

        await service.send(mailboxDto, 'user-1')

        expect(mailService.sendCustomEmail).not.toHaveBeenCalled()
        expect(row.status).toBe(CompanyEmailRecipientStatusEnum.FAILED)
        expect(row.channel).toBe(CompanyEmailChannelEnum.MAILBOX)
      },
    )

    it('leaves the mailbox rows for the resume task while One is unavailable', async () => {
      // A fresh batch: the resume task will still pick it up.
      companyEmailModel.findOne.mockResolvedValue({
        status: CompanyEmailStatusEnum.QUEUED,
        createdAt: new Date(),
      })
      const first = makeMailboxRow({ email: 'skra@fyrirtaeki.is' })
      const second = makeMailboxRow({ companyId: 'company-2' })
      recipientModel.findAll.mockResolvedValue([first, second])
      // Also what every row gets for 60 s after one failed Login.
      mailboxDeliveryService.deliverToMailbox.mockResolvedValue({
        status: 'UNAVAILABLE',
        reason: 'Login 401',
      })

      await service.send(mailboxDto, 'user-1')

      // One call, then the rest are left: no burst of FAILED rows inside the
      // Login backoff, no timeline entries, no email.
      expect(mailboxDeliveryService.deliverToMailbox).toHaveBeenCalledTimes(1)
      expect(first.status).toBe(CompanyEmailRecipientStatusEnum.PENDING)
      expect(second.status).toBe(CompanyEmailRecipientStatusEnum.PENDING)
      expect(companyEventService.emitCustomEmailOutcome).not.toHaveBeenCalled()
      expect(mailService.sendCustomEmail).not.toHaveBeenCalled()
      // Not COMPLETED: the batch stays SENDING for the resume task.
      expect(companyEmailModel.update).not.toHaveBeenCalledWith(
        expect.objectContaining({ status: CompanyEmailStatusEnum.COMPLETED }),
        expect.anything(),
      )
    })

    it('keeps sending the email rows of a batch whose mailbox rows wait for One', async () => {
      companyEmailModel.findOne.mockResolvedValue({
        status: CompanyEmailStatusEnum.QUEUED,
        createdAt: new Date(),
      })
      const mailbox = makeMailboxRow()
      const email = makeMailboxRow({
        companyId: 'company-2',
        channel: CompanyEmailChannelEnum.EMAIL,
        email: 'skra@fyrirtaeki.is',
      })
      const laterMailbox = makeMailboxRow({ companyId: 'company-3' })
      recipientModel.findAll.mockResolvedValue([mailbox, email, laterMailbox])
      mailboxDeliveryService.deliverToMailbox.mockResolvedValue({
        status: 'UNAVAILABLE',
        reason: 'Login 401',
      })

      await service.send(mailboxDto, 'user-1')

      expect(mailboxDeliveryService.deliverToMailbox).toHaveBeenCalledTimes(1)
      expect(mailService.sendCustomEmail).toHaveBeenCalledTimes(1)
      expect(email.status).toBe(CompanyEmailRecipientStatusEnum.SENT)
      expect(mailbox.status).toBe(CompanyEmailRecipientStatusEnum.PENDING)
      expect(laterMailbox.status).toBe(CompanyEmailRecipientStatusEnum.PENDING)
    })

    it('fails the row when the resume window would close before the next pick-up', async () => {
      // Inside 24 h, but past the last moment a stale heartbeat plus a tick
      // still lands inside it: deferring would strand the row.
      companyEmailModel.findOne.mockResolvedValue({
        status: CompanyEmailStatusEnum.SENDING,
        // 47.5 min left: one tick of headroom (45) would still defer; the
        // stale window plus two ticks (50) does not.
        createdAt: new Date(Date.now() - (24 * 60 - 47.5) * 60 * 1000),
      })
      const row = makeMailboxRow()
      recipientModel.findAll.mockResolvedValue([row])
      mailboxDeliveryService.deliverToMailbox.mockResolvedValue({
        status: 'UNAVAILABLE',
        reason: 'Login 401',
      })

      await service.send(mailboxDto, 'user-1')

      expect(row.status).toBe(CompanyEmailRecipientStatusEnum.FAILED)
    })

    it('still defers just inside the headroom', async () => {
      companyEmailModel.findOne.mockResolvedValue({
        status: CompanyEmailStatusEnum.SENDING,
        createdAt: new Date(Date.now() - (24 * 60 - 55) * 60 * 1000),
      })
      const row = makeMailboxRow()
      recipientModel.findAll.mockResolvedValue([row])
      mailboxDeliveryService.deliverToMailbox.mockResolvedValue({
        status: 'UNAVAILABLE',
        reason: 'Login 401',
      })

      await service.send(mailboxDto, 'user-1')

      expect(row.status).toBe(CompanyEmailRecipientStatusEnum.PENDING)
    })

    it('fails the row once the batch is too old to wait for One, and does not email it', async () => {
      companyEmailModel.findOne.mockResolvedValue({
        status: CompanyEmailStatusEnum.SENDING,
        createdAt: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000),
      })
      const row = makeMailboxRow({ email: 'skra@fyrirtaeki.is' })
      recipientModel.findAll.mockResolvedValue([row])
      mailboxDeliveryService.deliverToMailbox.mockResolvedValue({
        status: 'UNAVAILABLE',
        reason: 'Login 401',
      })

      await service.send(mailboxDto, 'user-1')

      expect(row.status).toBe(CompanyEmailRecipientStatusEnum.FAILED)
      expect(row.channel).toBe(CompanyEmailChannelEnum.MAILBOX)
      expect(mailService.sendCustomEmail).not.toHaveBeenCalled()
      expect(companyEventService.emitCustomEmailOutcome).toHaveBeenCalledWith(
        expect.anything(),
        expect.anything(),
        CompanyEventTypeEnum.CUSTOM_EMAIL_FAILED,
        expect.anything(),
        expect.anything(),
        expect.anything(),
        'ekki tókst að senda í stafrænt pósthólf',
      )
    })

    it('records a quarantined answer as skipped, without email', async () => {
      const row = makeMailboxRow({ email: 'skra@fyrirtaeki.is' })
      recipientModel.findAll.mockResolvedValue([row])
      mailboxDeliveryService.deliverToMailbox.mockResolvedValue({
        status: 'QUARANTINED',
      })

      await service.send(mailboxDto, 'user-1')

      expect(row.status).toBe(
        CompanyEmailRecipientStatusEnum.SKIPPED_QUARANTINED,
      )
      expect(mailService.sendCustomEmail).not.toHaveBeenCalled()
    })

    it.each([
      ['UNCERTAIN', { status: 'UNCERTAIN', deliveryId: 'd-1' }],
      ['IN_PROGRESS', { status: 'IN_PROGRESS', deliveryId: 'd-1' }],
      [
        'skipped',
        {
          status: 'FAILED',
          deliveryId: 'd-1',
          attempts: 5,
          skipped: 'ATTEMPTS_EXHAUSTED',
        },
      ],
    ])(
      'never emails on top of a delivery One may hold (%s)',
      async (_label, result) => {
        const row = makeMailboxRow({ email: 'skra@fyrirtaeki.is' })
        recipientModel.findAll.mockResolvedValue([row])
        mailboxDeliveryService.deliverToMailbox.mockResolvedValue(result)

        await service.send(mailboxDto, 'user-1')

        expect(mailService.sendCustomEmail).not.toHaveBeenCalled()
        expect(row.status).toBe(
          CompanyEmailRecipientStatusEnum.MAILBOX_UNCONFIRMED,
        )
        expect(companyEventService.emitCustomEmailOutcome).toHaveBeenCalledWith(
          expect.anything(),
          expect.anything(),
          CompanyEventTypeEnum.CUSTOM_EMAIL_UNCONFIRMED,
          expect.anything(),
          expect.anything(),
          expect.anything(),
          expect.stringContaining('athugið í One'),
        )
      },
    )

    it('fails the row, without email, when a clean failure throws', async () => {
      const row = makeMailboxRow({ email: 'skra@fyrirtaeki.is' })
      recipientModel.findAll.mockResolvedValue([row])
      mailboxDeliveryService.deliverToMailbox.mockRejectedValue(
        new Error('SendDocToIslandIs failed'),
      )
      mailboxDeliveryService.findDelivery.mockResolvedValue({
        status: 'FAILED',
        documentFiled: false,
        interrupted: false,
      })

      await service.send(mailboxDto, 'user-1')

      expect(row.status).toBe(CompanyEmailRecipientStatusEnum.FAILED)
      expect(row.error).toBe('mailbox: SendDocToIslandIs failed')
      expect(mailService.sendCustomEmail).not.toHaveBeenCalled()
      expect(companyEventService.emitCustomEmailOutcome).toHaveBeenCalledWith(
        expect.anything(),
        expect.anything(),
        CompanyEventTypeEnum.CUSTOM_EMAIL_FAILED,
        expect.anything(),
        expect.anything(),
        expect.anything(),
        'ekki tókst að senda í stafrænt pósthólf',
      )
    })

    it.each([
      [
        'UNCERTAIN',
        { status: 'UNCERTAIN', documentFiled: false, interrupted: false },
      ],
      [
        'interrupted mid-call',
        { status: 'FAILED', documentFiled: true, interrupted: true },
      ],
      [
        'held by a live worker',
        {
          status: 'FAILED',
          documentFiled: false,
          interrupted: false,
          inProgress: true,
        },
      ],
    ])(
      'marks the row unconfirmed when a throw leaves the delivery %s',
      async (_label, state) => {
        const row = makeMailboxRow()
        recipientModel.findAll.mockResolvedValue([row])
        mailboxDeliveryService.deliverToMailbox.mockRejectedValue(
          new Error('CreateDocument timed out'),
        )
        mailboxDeliveryService.findDelivery.mockResolvedValue(state)

        await service.send(mailboxDto, 'user-1')

        expect(row.status).toBe(
          CompanyEmailRecipientStatusEnum.MAILBOX_UNCONFIRMED,
        )
      },
    )

    it('fails the row, retryable, when the send step of a filed letter failed cleanly', async () => {
      // The same key resumes at the send, so nothing is filed twice.
      const row = makeMailboxRow()
      recipientModel.findAll.mockResolvedValue([row])
      mailboxDeliveryService.deliverToMailbox.mockRejectedValue(
        new Error('SendDocToIslandIs 500'),
      )
      mailboxDeliveryService.findDelivery.mockResolvedValue({
        status: 'FAILED',
        documentFiled: true,
        interrupted: false,
        inProgress: false,
        sent: false,
      })

      await service.send(mailboxDto, 'user-1')

      expect(row.status).toBe(CompanyEmailRecipientStatusEnum.FAILED)
    })

    it.each([
      [
        'a filed letter One could not take',
        {
          status: 'FAILED',
          documentFiled: true,
          interrupted: false,
          inProgress: false,
          sent: false,
        },
        CompanyEmailRecipientStatusEnum.FAILED,
      ],
      [
        'a call cut off mid-way',
        {
          status: 'DOCUMENT_CREATED',
          documentFiled: true,
          interrupted: true,
          inProgress: false,
          sent: false,
        },
        CompanyEmailRecipientStatusEnum.MAILBOX_UNCONFIRMED,
      ],
      [
        'a letter One already sent',
        {
          status: 'SENT',
          documentFiled: true,
          interrupted: false,
          inProgress: false,
          sent: true,
        },
        CompanyEmailRecipientStatusEnum.MAILBOX_UNCONFIRMED,
      ],
      [
        // `skipped` names a row that exists; not finding it again is unknown,
        // not "nothing attempted".
        'a delivery row that cannot be found again',
        null,
        CompanyEmailRecipientStatusEnum.MAILBOX_UNCONFIRMED,
      ],
    ])(
      'maps a skipped UNAVAILABLE answer for %s',
      async (_label, state, expected) => {
        // An old batch: not deferred, so the row's outcome is written.
        companyEmailModel.findOne.mockResolvedValue({
          status: CompanyEmailStatusEnum.SENDING,
          createdAt: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000),
        })
        const row = makeMailboxRow()
        recipientModel.findAll.mockResolvedValue([row])
        mailboxDeliveryService.deliverToMailbox.mockResolvedValue({
          status: 'FAILED',
          deliveryId: 'd-1',
          skipped: 'UNAVAILABLE',
        })
        mailboxDeliveryService.findDelivery.mockResolvedValue(state)

        await service.send(mailboxDto, 'user-1')

        expect(row.status).toBe(expected)
      },
    )

    it('leaves a skipped UNAVAILABLE row PENDING for the resume task in a young batch', async () => {
      companyEmailModel.findOne.mockResolvedValue({
        status: CompanyEmailStatusEnum.QUEUED,
        createdAt: new Date(),
      })
      const row = makeMailboxRow()
      recipientModel.findAll.mockResolvedValue([row])
      mailboxDeliveryService.deliverToMailbox.mockResolvedValue({
        status: 'FAILED',
        deliveryId: 'd-1',
        skipped: 'UNAVAILABLE',
      })
      mailboxDeliveryService.findDelivery.mockResolvedValue({
        status: 'FAILED',
        documentFiled: true,
        interrupted: false,
        inProgress: false,
        sent: false,
      })

      await service.send(mailboxDto, 'user-1')

      // Transient: One is down, so waiting helps. Not cut off either: the
      // resume delivers it again under its key, and a batch that ends first
      // fails it with a retry rather than marking it unconfirmed.
      expect(row.status).toBe(CompanyEmailRecipientStatusEnum.PENDING)
      expect(row).toMatchObject({ sendStartedAt: null })
      expect(companyEventService.emitCustomEmailOutcome).not.toHaveBeenCalled()
    })

    it('fails a skipped ATTEMPTS_EXHAUSTED row at once even in a young batch', async () => {
      // Not transient: waiting does not re-arm a delivery out of attempts.
      companyEmailModel.findOne.mockResolvedValue({
        status: CompanyEmailStatusEnum.QUEUED,
        createdAt: new Date(),
      })
      const row = makeMailboxRow()
      recipientModel.findAll.mockResolvedValue([row])
      mailboxDeliveryService.deliverToMailbox.mockResolvedValue({
        status: 'FAILED',
        deliveryId: 'd-1',
        attempts: 5,
        skipped: 'ATTEMPTS_EXHAUSTED',
      })
      mailboxDeliveryService.findDelivery.mockResolvedValue({
        status: 'FAILED',
        documentFiled: false,
        interrupted: false,
        inProgress: false,
        sent: false,
      })

      await service.send(mailboxDto, 'user-1')

      expect(row.status).toBe(CompanyEmailRecipientStatusEnum.FAILED)
    })

    it('marks a thrown delivery unconfirmed when its status is one this code does not know', async () => {
      const row = makeMailboxRow()
      recipientModel.findAll.mockResolvedValue([row])
      mailboxDeliveryService.deliverToMailbox.mockRejectedValue(
        new Error('CreateDocument timed out'),
      )
      mailboxDeliveryService.findDelivery.mockResolvedValue({
        status: 'ARCHIVED',
        documentFiled: false,
        interrupted: false,
        inProgress: false,
        sent: false,
      })

      await service.send(mailboxDto, 'user-1')

      expect(row.status).toBe(
        CompanyEmailRecipientStatusEnum.MAILBOX_UNCONFIRMED,
      )
    })

    const thrownWithNothingAtOne = () => {
      mailboxDeliveryService.deliverToMailbox.mockRejectedValue(
        new Error('SendDocToIslandIs failed'),
      )
      mailboxDeliveryService.findDelivery.mockResolvedValue({
        status: 'FAILED',
        documentFiled: false,
        interrupted: false,
        inProgress: false,
        sent: false,
      })
    }
    const answeredUncertain = () => {
      mailboxDeliveryService.deliverToMailbox.mockResolvedValue({
        status: 'UNCERTAIN',
        deliveryId: 'd-1',
      })
    }

    it('records a thrown delivery SENT when its own record says the letter was sent', async () => {
      const row = makeMailboxRow()
      recipientModel.findAll.mockResolvedValue([row])
      mailboxDeliveryService.deliverToMailbox.mockRejectedValue(
        new Error('audit write failed'),
      )
      mailboxDeliveryService.findDelivery.mockResolvedValue({
        status: 'SENT',
        documentFiled: true,
        interrupted: false,
        inProgress: false,
        sent: true,
      })

      await service.send(mailboxDto, 'user-1')

      expect(row.status).toBe(CompanyEmailRecipientStatusEnum.SENT)
      expect(row.error).toBeNull()
    })

    it.each([
      [
        'a clean failure',
        thrownWithNothingAtOne,
        CompanyEmailRecipientStatusEnum.FAILED,
        CompanyEventTypeEnum.CUSTOM_EMAIL_FAILED,
      ],
      [
        'an UNCERTAIN answer',
        answeredUncertain,
        CompanyEmailRecipientStatusEnum.MAILBOX_UNCONFIRMED,
        CompanyEventTypeEnum.CUSTOM_EMAIL_UNCONFIRMED,
      ],
    ])(
      'writes %s again when the batch aborts on its write',
      async (_label, arrangeDelivery, status, eventType) => {
        const row = makeMailboxRow({ id: 'row-m' })
        row.update
          .mockResolvedValueOnce(undefined) // the send marker
          .mockRejectedValue(new Error('connection reset'))
        recipientModel.findAll.mockResolvedValue([row])
        recipientModel.update.mockResolvedValue([1])
        companyEmailModel.update.mockResolvedValue([1])
        arrangeDelivery()

        await service.send(mailboxDto, 'user-1')

        expect(recipientModel.update).toHaveBeenCalledWith(
          expect.objectContaining({
            status,
            channel: CompanyEmailChannelEnum.MAILBOX,
          }),
          {
            where: {
              id: 'row-m',
              status: CompanyEmailRecipientStatusEnum.PENDING,
            },
            transaction: null,
          },
        )
        expect(companyEventService.emitCustomEmailOutcome).toHaveBeenCalledWith(
          row.companyId,
          expect.anything(),
          eventType,
          expect.anything(),
          expect.anything(),
          'user-1',
          expect.anything(),
        )
      },
    )

    it('marks a skipped row unconfirmed, logged, when the delivery cannot be read back', async () => {
      companyEmailModel.findOne.mockResolvedValue({
        status: CompanyEmailStatusEnum.SENDING,
        createdAt: new Date(Date.now() - 2 * 24 * 60 * 60 * 1000),
      })
      const row = makeMailboxRow()
      recipientModel.findAll.mockResolvedValue([row])
      mailboxDeliveryService.deliverToMailbox.mockResolvedValue({
        status: 'FAILED',
        deliveryId: 'd-1',
        skipped: 'UNAVAILABLE',
      })
      mailboxDeliveryService.findDelivery.mockRejectedValue(
        new Error('connection lost'),
      )

      await service.send(mailboxDto, 'user-1')

      expect(row.status).toBe(
        CompanyEmailRecipientStatusEnum.MAILBOX_UNCONFIRMED,
      )
      expect(logger.warn).toHaveBeenCalledWith(
        'Could not read back a company message delivery',
        expect.objectContaining({ errorMessage: 'connection lost' }),
      )
    })

    it('marks the row unconfirmed when the delivery cannot be read back', async () => {
      const row = makeMailboxRow()
      recipientModel.findAll.mockResolvedValue([row])
      mailboxDeliveryService.deliverToMailbox.mockRejectedValue(
        new Error('CreateDocument timed out'),
      )
      mailboxDeliveryService.findDelivery.mockRejectedValue(
        new Error('connection lost'),
      )

      await service.send(mailboxDto, 'user-1')

      expect(row.status).toBe(
        CompanyEmailRecipientStatusEnum.MAILBOX_UNCONFIRMED,
      )
    })

    it('fails the row when it threw before any delivery was written', async () => {
      const row = makeMailboxRow()
      recipientModel.findAll.mockResolvedValue([row])
      mailboxDeliveryService.deliverToMailbox.mockRejectedValue(
        new Error('company not found'),
      )
      mailboxDeliveryService.findDelivery.mockResolvedValue(null)

      await service.send(mailboxDto, 'user-1')

      expect(row.status).toBe(CompanyEmailRecipientStatusEnum.FAILED)
    })

    it('refuses an attachment that is not a PDF, whatever its name', async () => {
      uploadService.fetchObject.mockResolvedValue(Buffer.from('PK\u0003\u0004'))

      await expect(
        service.send(
          {
            ...mailboxDto,
            attachments: [
              {
                key: 'doe-imports/mail-attachment/x.pdf',
                filename: 'skjal.pdf',
              },
            ],
          },
          'user-1',
        ),
      ).rejects.toBeInstanceOf(BadRequestException)
      expect(companyEmailModel.create).not.toHaveBeenCalled()
    })

    it('refuses a PDF the letter merge cannot read, before queuing the batch, and says why', async () => {
      openMailbox()
      uploadService.fetchObject.mockResolvedValue(pdfBuffer(1024))
      jest
        .mocked(mergePdfs)
        .mockRejectedValueOnce(new Error('Input document is encrypted'))

      await expect(
        service.send(
          {
            ...mailboxDto,
            attachments: [
              {
                key: 'doe-imports/mail-attachment/x.pdf',
                filename: 'laest.pdf',
              },
            ],
          },
          'user-1',
        ),
      ).rejects.toThrow('cannot be merged into a mailbox letter')
      expect(companyEmailModel.create).not.toHaveBeenCalled()
      expect(mailboxDeliveryService.deliverToMailbox).not.toHaveBeenCalled()
    })

    it('attaches a PDF the merge cannot read to an email-only send as it is', async () => {
      uploadService.fetchObject.mockResolvedValue(pdfBuffer(1024))

      await service.send(
        {
          ...validDto,
          attachments: [
            {
              key: 'doe-imports/mail-attachment/x.pdf',
              filename: 'adeins-eigandalykilord.pdf',
            },
          ],
        },
        'user-1',
      )

      expect(mergePdfs).not.toHaveBeenCalled()
      expect(companyEmailModel.create).toHaveBeenCalled()
    })

    it('emits every skip entry before the first send', async () => {
      const pending = makeMailboxRow({
        companyName: 'A ehf.',
        email: 'a@fyrirtaeki.is',
        channel: CompanyEmailChannelEnum.EMAIL,
      })
      const skipped = makeMailboxRow({
        companyName: 'B ehf.',
        status: CompanyEmailRecipientStatusEnum.SKIPPED_QUARANTINED,
        channel: CompanyEmailChannelEnum.EMAIL,
      })
      recipientModel.findAll.mockResolvedValue([pending, skipped])
      const order: string[] = []
      companyEventService.emitCustomEmailOutcome.mockImplementation(
        async (_id: string, _s: string, type: string) => {
          order.push(type)
        },
      )
      companyEmailModel.update.mockImplementation(
        async (values: { status?: string }) => {
          if (values.status) order.push(values.status)
          return [1]
        },
      )

      await service.send(mailboxDto, 'user-1')

      // The skip goes out while the batch is still QUEUED, so a run that dies
      // before SENDING has its resume repeat the pass rather than skip it.
      expect(order).toEqual([
        CompanyEventTypeEnum.CUSTOM_EMAIL_SKIPPED,
        CompanyEmailStatusEnum.SENDING,
        CompanyEventTypeEnum.CUSTOM_EMAIL_SENT,
        CompanyEmailStatusEnum.COMPLETED,
      ])
    })

    it('stops when it no longer holds the batch, and sends nothing more', async () => {
      // It stalled past the stale window and the resume task claimed the batch:
      // its next heartbeat, conditional on the one it last wrote, is refused.
      recipientModel.findAll.mockResolvedValue([
        makeMailboxRow({
          companyName: 'A ehf.',
          email: 'a@x.is',
          channel: CompanyEmailChannelEnum.EMAIL,
        }),
        makeMailboxRow({
          companyName: 'B ehf.',
          email: 'b@x.is',
          channel: CompanyEmailChannelEnum.EMAIL,
        }),
      ])
      companyEmailModel.update
        .mockResolvedValueOnce([1]) // SENDING
        .mockResolvedValueOnce([1]) // heartbeat before A
        .mockResolvedValueOnce([0]) // heartbeat before B: taken over

      await service.send(mailboxDto, 'user-1')

      expect(mailService.sendCustomEmail.mock.calls.map(([to]) => to)).toEqual([
        'a@x.is',
      ])
      expect(companyEmailModel.update).not.toHaveBeenCalledWith(
        expect.objectContaining({ status: CompanyEmailStatusEnum.COMPLETED }),
        expect.anything(),
      )
      // Each write is conditional on the heartbeat the previous one wrote.
      const [, [, first], [, second]] = companyEmailModel.update.mock.calls
      const [[sending]] = companyEmailModel.update.mock.calls
      expect(first.where.heartbeatAt).toBe(sending.heartbeatAt)
      expect(second.where.heartbeatAt).toBe(
        companyEmailModel.update.mock.calls[1][0].heartbeatAt,
      )
    })

    it('writes a heartbeat before every row it sends', async () => {
      recipientModel.findAll.mockResolvedValue([
        makeMailboxRow({
          email: 'a@x.is',
          channel: CompanyEmailChannelEnum.EMAIL,
        }),
        makeMailboxRow({
          email: 'b@x.is',
          channel: CompanyEmailChannelEnum.EMAIL,
        }),
      ])
      const order: string[] = []
      companyEmailModel.update.mockImplementation(
        async (values: Record<string, unknown>) => {
          if (Object.keys(values).join() === 'heartbeatAt') order.push('beat')
          return [1]
        },
      )
      mailService.sendCustomEmail.mockImplementation(async (to: string) => {
        order.push(to)
        return { ok: true }
      })

      await service.send(mailboxDto, 'user-1')

      expect(order).toEqual(['beat', 'a@x.is', 'beat', 'b@x.is'])
    })

    it('counts the mailbox recipients the send queued', async () => {
      openMailbox()
      companyService.findMailRecipientsByIds.mockResolvedValue([
        makeCompany({ id: 'a', email: null }),
      ])

      await expect(service.send(mailboxDto, 'user-1')).resolves.toMatchObject({
        recipientCount: 1,
        mailboxCount: 1,
      })
    })

    it('reports unconfirmed letters apart from failures', async () => {
      companyEmailModel.findOneOrThrow.mockResolvedValue({
        id: batchId,
        subject: 'Innköllun',
        bodyHtml: '<p>Halló</p>',
        status: CompanyEmailStatusEnum.COMPLETED,
        createdBy: null,
        attachments: [],
        copyToEmail: null,
        createdAt: new Date(),
        completedAt: new Date(),
      })
      recipientModel.findAll.mockResolvedValue([
        { status: CompanyEmailRecipientStatusEnum.FAILED },
        { status: CompanyEmailRecipientStatusEnum.MAILBOX_UNCONFIRMED },
        { status: CompanyEmailRecipientStatusEnum.MAILBOX_UNCONFIRMED },
      ])

      await expect(service.getById(batchId)).resolves.toMatchObject({
        failedCount: 1,
        unconfirmedCount: 2,
      })
    })

    it('counts a closed mailbox as skipped, in the send and when read back', async () => {
      // An allowlist naming only the first company.
      mailboxOpen.everyone = null
      mailboxOpen.allows.mockImplementation((kt: string) => kt === '1')
      companyService.findMailRecipientsByIds.mockResolvedValue([
        makeCompany({ id: 'a', nationalId: '1' }),
        makeCompany({ id: 'b', nationalId: '2' }),
      ])

      const sent = await service.send(
        { ...mailboxDto, companyIds: ['a', 'b'] },
        'user-1',
      )
      expect(sent).toMatchObject({ recipientCount: 1, skippedCount: 1 })

      companyEmailModel.findOneOrThrow.mockResolvedValue({
        id: batchId,
        subject: 'Innköllun',
        bodyHtml: '<p>Halló</p>',
        status: CompanyEmailStatusEnum.COMPLETED,
        createdBy: null,
        attachments: [],
        copyToEmail: null,
        createdAt: new Date(),
        completedAt: new Date(),
      })
      recipientModel.findAll.mockResolvedValue([
        { status: CompanyEmailRecipientStatusEnum.SENT },
        { status: CompanyEmailRecipientStatusEnum.SKIPPED_MAILBOX_CLOSED },
      ])

      await expect(service.getById(batchId)).resolves.toMatchObject({
        sentCount: 1,
        skippedCount: 1,
      })
    })

    it('runs the attachment checks in preview, as send does', async () => {
      openMailbox()
      uploadService.fetchObject.mockResolvedValue(pdfBuffer(1024))
      jest
        .mocked(mergePdfs)
        .mockRejectedValueOnce(new Error('Input document is encrypted'))

      await expect(
        service.preview({
          ...mailboxDto,
          attachments: [
            {
              key: 'doe-imports/mail-attachment/x.pdf',
              filename: 'laest.pdf',
            },
          ],
        }),
      ).rejects.toBeInstanceOf(BadRequestException)
    })
  })

  describe('settling a reconciled mailbox letter', () => {
    const unconfirmed = () => ({
      id: 'recipient-1',
      companyId: 'company-1',
      channel: CompanyEmailChannelEnum.MAILBOX,
      status: CompanyEmailRecipientStatusEnum.MAILBOX_UNCONFIRMED,
      company: { status: CompanyStatusEnum.ACTIVE },
    })

    beforeEach(() => {
      recipientModel.findOne.mockResolvedValue(unconfirmed())
      recipientModel.update.mockResolvedValue([1])
      companyEmailModel.findByPk.mockResolvedValue({
        id: 'email-1',
        subject: 'Innköllun jafnréttisáætlana',
      })
    })

    it('marks the recipient SENT and logs it under the person who checked', async () => {
      await service.settleReconciledMailbox(
        'email-1',
        'company-1',
        'SENT',
        'admin-1',
      )

      const [values, options] = recipientModel.update.mock.calls[0]
      expect(values).toEqual(
        expect.objectContaining({
          status: CompanyEmailRecipientStatusEnum.SENT,
          error: null,
        }),
      )
      expect(options.where).toEqual({
        id: 'recipient-1',
        status: CompanyEmailRecipientStatusEnum.MAILBOX_UNCONFIRMED,
      })
      // The delivery is already committed and nothing reconciles this row
      // again: a settle that rolled back with the request would leave it
      // MAILBOX_UNCONFIRMED for good.
      expect(options.transaction).toBeNull()
      expect(companyEmailModel.findByPk.mock.calls[0][1].transaction).toBeNull()
      expect(companyEventService.emitCustomEmailOutcome).toHaveBeenCalledWith(
        'company-1',
        CompanyStatusEnum.ACTIVE,
        CompanyEventTypeEnum.CUSTOM_EMAIL_SENT,
        'email-1',
        'Innköllun jafnréttisáætlana',
        'admin-1',
        'sent í stafrænt pósthólf á island.is',
      )
    })

    // Both filters matter: the company scopes the batch's row to this
    // delivery, and the status is what stops a settled row being rewritten.
    it('looks up only this company’s unconfirmed row, outside the request transaction', async () => {
      await service.settleReconciledMailbox(
        'email-1',
        'company-1',
        'SENT',
        'admin-1',
      )

      const [query] = recipientModel.findOne.mock.calls[0]
      expect(query.where).toEqual({
        companyEmailId: 'email-1',
        companyId: 'company-1',
        status: CompanyEmailRecipientStatusEnum.MAILBOX_UNCONFIRMED,
      })
      expect(query.transaction).toBeNull()
    })

    it('settles the row but writes no subjectless entry when the batch is gone', async () => {
      companyEmailModel.findByPk.mockResolvedValue(null)

      await service.settleReconciledMailbox(
        'email-1',
        'company-1',
        'SENT',
        'admin-1',
      )

      expect(recipientModel.update).toHaveBeenCalled()
      expect(companyEventService.emitCustomEmailOutcome).not.toHaveBeenCalled()
      expect(logger.warn).toHaveBeenCalled()
    })

    it('marks a letter One never sent FAILED', async () => {
      await service.settleReconciledMailbox(
        'email-1',
        'company-1',
        'NOT_SENT',
        'admin-1',
      )

      expect(recipientModel.update.mock.calls[0][0]).toEqual(
        expect.objectContaining({
          status: CompanyEmailRecipientStatusEnum.FAILED,
          sentAt: null,
          error: 'mailbox: not sent, confirmed in One',
        }),
      )
      expect(companyEventService.emitCustomEmailOutcome).toHaveBeenCalledWith(
        'company-1',
        CompanyStatusEnum.ACTIVE,
        CompanyEventTypeEnum.CUSTOM_EMAIL_FAILED,
        'email-1',
        'Innköllun jafnréttisáætlana',
        'admin-1',
        'ekki tókst að senda í stafrænt pósthólf',
      )
    })

    it('leaves a recipient that is no longer unconfirmed alone', async () => {
      recipientModel.findOne.mockResolvedValue(null)

      await service.settleReconciledMailbox(
        'email-1',
        'company-1',
        'SENT',
        'admin-1',
      )

      expect(recipientModel.update).not.toHaveBeenCalled()
      expect(companyEventService.emitCustomEmailOutcome).not.toHaveBeenCalled()
    })

    it('logs nothing when another path settled the row first', async () => {
      recipientModel.update.mockResolvedValue([0])

      await service.settleReconciledMailbox(
        'email-1',
        'company-1',
        'SENT',
        'admin-1',
      )

      expect(companyEventService.emitCustomEmailOutcome).not.toHaveBeenCalled()
    })
  })

  describe('resuming a batch its process left', () => {
    const resumeBatchId = '9c3e1d2b-4a5f-4b6c-8d7e-0f1a2b3c4d5e'
    const makeBatch = (overrides: Record<string, unknown> = {}) => ({
      id: 'batch-1',
      status: CompanyEmailStatusEnum.SENDING,
      subject: 'Innköllun',
      bodyHtml: '<p>Halló</p>',
      createdByUserId: 'user-7',
      attachments: [],
      ...overrides,
    })
    const makeResumeRow = (overrides: Record<string, unknown> = {}) => {
      const row = {
        companyId: 'company-1',
        companyName: 'Fyrirtæki ehf.',
        email: 'skra@fyrirtaeki.is' as string | null,
        error: null as string | null,
        status: CompanyEmailRecipientStatusEnum.PENDING,
        channel: CompanyEmailChannelEnum.EMAIL,
        company: { id: 'company-1', status: CompanyStatusEnum.ACTIVE },
        update: jest.fn(),
        ...overrides,
      }
      row.update.mockImplementation(async (values: Record<string, unknown>) => {
        Object.assign(row, values)
        return row
      })
      return row
    }

    const MINUTE = 60 * 1000

    it('claims one batch, the first whose conditional claim it wins', async () => {
      companyEmailModel.findAll.mockResolvedValue([{ id: 'a' }, { id: 'b' }])
      companyEmailModel.update
        .mockResolvedValueOnce([0])
        .mockResolvedValueOnce([1])

      await expect(service.claimStaleBatch()).resolves.toBe('b')
      expect(companyEmailModel.update).toHaveBeenCalledTimes(2)
      // Written outside the task's lock transaction, and still conditional.
      const [, options] = companyEmailModel.update.mock.lastCall
      expect(options.transaction).toBeNull()
      // The same stale predicate the search used, so a batch another container
      // claimed in between (fresh heartbeat) is not claimed twice.
      const [{ where: searched }] = companyEmailModel.findAll.mock.calls[0]
      expect(options.where.id).toBe('b')
      expect(options.where.status).toEqual(searched.status)
      expect(options.where.createdAt).toEqual({ [Op.gte]: expect.any(Date) })
      expect(options.where[Op.or]).toEqual([
        { heartbeatAt: { [Op.lt]: expect.any(Date) } },
        { heartbeatAt: null, createdAt: { [Op.lt]: expect.any(Date) } },
      ])
    })

    it('claims nothing when no batch is stale', async () => {
      companyEmailModel.findAll.mockResolvedValue([])

      await expect(service.claimStaleBatch()).resolves.toBeNull()
      expect(companyEmailModel.update).not.toHaveBeenCalled()
    })

    it('looks for QUEUED or SENDING batches, silent for 40 minutes, from the last day', async () => {
      companyEmailModel.findAll.mockResolvedValue([])
      // The service reads the clock itself, so bound it from both sides: a
      // millisecond can pass between these reads and the service's own.
      const before = Date.now()
      await service.claimStaleBatch()
      const after = Date.now()
      const expectAgo = (value: Date, ms: number) => {
        expect(value.getTime()).toBeGreaterThanOrEqual(before - ms)
        expect(value.getTime()).toBeLessThanOrEqual(after - ms)
      }

      const [{ where }] = companyEmailModel.findAll.mock.calls[0]
      expect(where.status).toEqual([
        CompanyEmailStatusEnum.QUEUED,
        CompanyEmailStatusEnum.SENDING,
      ])
      expectAgo(where.createdAt[Op.gte] as Date, 24 * 60 * MINUTE)

      const [silent, neverStarted] = where[Op.or]
      const cutoff = silent.heartbeatAt[Op.lt] as Date
      expectAgo(cutoff, 40 * MINUTE)
      expect(neverStarted).toEqual({
        heartbeatAt: null,
        createdAt: { [Op.lt]: cutoff },
      })
    })

    it('holds the batch by the heartbeat its claim wrote', async () => {
      const claimedAt = new Date('2026-12-09T10:00:00Z')
      companyEmailModel.findOne
        .mockResolvedValueOnce(makeBatch({ heartbeatAt: claimedAt }))
        .mockResolvedValue({ status: CompanyEmailStatusEnum.SENDING })
      recipientModel.findAll.mockResolvedValue([])

      await service.resumeBatch('batch-1')

      expect(companyEmailModel.update).toHaveBeenCalledWith(
        expect.objectContaining({ status: CompanyEmailStatusEnum.SENDING }),
        {
          where: expect.objectContaining({
            id: 'batch-1',
            heartbeatAt: claimedAt,
          }),
        },
      )
    })

    it('emits the skip entries again for a batch that died before SENDING', async () => {
      companyEmailModel.findOne
        .mockResolvedValueOnce(
          makeBatch({ status: CompanyEmailStatusEnum.QUEUED }),
        )
        .mockResolvedValue({ status: CompanyEmailStatusEnum.QUEUED })
      recipientModel.findAll.mockResolvedValue([
        makeResumeRow({
          status: CompanyEmailRecipientStatusEnum.SKIPPED_QUARANTINED,
        }),
      ])

      await service.resumeBatch('batch-1')

      expect(companyEventService.emitCustomEmailOutcome).toHaveBeenCalledWith(
        'company-1',
        CompanyStatusEnum.ACTIVE,
        CompanyEventTypeEnum.CUSTOM_EMAIL_SKIPPED,
        'batch-1',
        'Innköllun',
        'user-7',
        expect.anything(),
      )
    })

    it('does nothing for a batch settled since it was claimed', async () => {
      companyEmailModel.findOne.mockResolvedValueOnce({
        id: 'batch-1',
        status: CompanyEmailStatusEnum.COMPLETED,
        attachments: [],
      })

      await service.resumeBatch('batch-1')

      expect(recipientModel.findAll).not.toHaveBeenCalled()
      expect(companyEmailModel.update).not.toHaveBeenCalled()
    })

    it('resumes a mailbox row under the delivery key the first run used', async () => {
      const row = makeResumeRow({
        channel: CompanyEmailChannelEnum.MAILBOX,
        companyId: '0b1c9f5e-6a43-4c1e-9d2f-1f2a3b4c5d6e',
      })
      companyEmailModel.findOne
        .mockResolvedValueOnce(
          makeBatch({ id: resumeBatchId, attachments: [] }),
        )
        .mockResolvedValue({ status: CompanyEmailStatusEnum.SENDING })
      recipientModel.findAll.mockResolvedValue([row])
      mailboxDeliveryService.deliverToMailbox.mockResolvedValue({
        status: 'SENT',
        deliveryId: 'd-1',
      })

      await service.resumeBatch(resumeBatchId)

      expect(mailboxDeliveryService.deliverToMailbox).toHaveBeenCalledWith(
        expect.objectContaining({
          idempotencyKey: `mailbox-delivery:v1:COMPANY_MESSAGE:0b1c9f5e-6a43-4c1e-9d2f-1f2a3b4c5d6e:${resumeBatchId.toUpperCase()}`,
        }),
      )
    })

    it('records an email row the first run cut off mid-send unconfirmed, without sending it again', async () => {
      const row = makeResumeRow({
        sendStartedAt: new Date(Date.now() - 60 * 60 * 1000),
      })
      companyEmailModel.findOne
        .mockResolvedValueOnce(
          makeBatch({ id: resumeBatchId, attachments: [] }),
        )
        .mockResolvedValue({ status: CompanyEmailStatusEnum.SENDING })
      recipientModel.findAll.mockResolvedValue([row])

      await service.resumeBatch(resumeBatchId)

      expect(mailService.sendCustomEmail).not.toHaveBeenCalled()
      expect(row.update).toHaveBeenCalledWith(
        expect.objectContaining({
          status: CompanyEmailRecipientStatusEnum.EMAIL_UNCONFIRMED,
          sendStartedAt: null,
        }),
      )
      expect(companyEventService.emitCustomEmailOutcome).toHaveBeenCalledWith(
        expect.anything(),
        expect.anything(),
        CompanyEventTypeEnum.CUSTOM_EMAIL_UNCONFIRMED,
        resumeBatchId,
        expect.anything(),
        expect.anything(),
        expect.stringContaining('óvíst hvort tölvupósturinn fór'),
      )
    })

    it('delivers a mailbox row the first run cut off again, under the same key', async () => {
      // One answers a repeated key from its own record: no second letter.
      const row = makeResumeRow({
        channel: CompanyEmailChannelEnum.MAILBOX,
        companyId: '0b1c9f5e-6a43-4c1e-9d2f-1f2a3b4c5d6e',
        sendStartedAt: new Date(Date.now() - 60 * 60 * 1000),
      })
      companyEmailModel.findOne
        .mockResolvedValueOnce(
          makeBatch({ id: resumeBatchId, attachments: [] }),
        )
        .mockResolvedValue({ status: CompanyEmailStatusEnum.SENDING })
      recipientModel.findAll.mockResolvedValue([row])
      mailboxDeliveryService.deliverToMailbox.mockResolvedValue({
        status: 'SENT',
        deliveryId: 'd-1',
      })

      await service.resumeBatch(resumeBatchId)

      expect(mailboxDeliveryService.deliverToMailbox).toHaveBeenCalledTimes(1)
      expect(row.update).toHaveBeenLastCalledWith(
        expect.objectContaining({
          status: CompanyEmailRecipientStatusEnum.SENT,
          sendStartedAt: null,
        }),
      )
    })

    it('finishes the PENDING rows with the staged attachments and the sender', async () => {
      const row = {
        companyId: 'company-1',
        companyName: 'Fyrirtæki ehf.',
        email: 'skra@fyrirtaeki.is',
        error: null,
        status: CompanyEmailRecipientStatusEnum.PENDING,
        channel: CompanyEmailChannelEnum.EMAIL,
        company: { id: 'company-1', status: CompanyStatusEnum.ACTIVE },
        update: jest.fn(),
      }
      companyEmailModel.findOne
        .mockResolvedValueOnce({
          id: 'batch-1',
          status: CompanyEmailStatusEnum.SENDING,
          subject: 'Innköllun',
          bodyHtml: '<p>Halló</p>',
          createdByUserId: 'user-7',
          attachments: [
            {
              filename: 'innkollun.pdf',
              s3Key: 'doe-imports/mail-attachment/x.pdf',
            },
          ],
        })
        .mockResolvedValue({ status: CompanyEmailStatusEnum.SENDING })
      uploadService.fetchObject.mockResolvedValue(pdfBuffer(10))
      recipientModel.findAll.mockResolvedValue([row])

      await service.resumeBatch('batch-1')

      expect(mailService.sendCustomEmail).toHaveBeenCalledWith(
        'skra@fyrirtaeki.is',
        'Innköllun',
        '<p>Halló</p>',
        [
          {
            filename: 'innkollun.pdf',
            content: pdfBuffer(10),
            label: 'innkollun.pdf',
          },
        ],
      )
      expect(companyEventService.emitCustomEmailOutcome).toHaveBeenCalledWith(
        'company-1',
        CompanyStatusEnum.ACTIVE,
        CompanyEventTypeEnum.CUSTOM_EMAIL_SENT,
        'batch-1',
        'Innköllun',
        'user-7',
        'sent í tölvupósti',
      )
    })

    it('fails the batch when a staged attachment cannot be read', async () => {
      const heartbeatAt = new Date()
      companyEmailModel.findOne.mockResolvedValueOnce({
        id: 'batch-1',
        status: CompanyEmailStatusEnum.SENDING,
        subject: 'Innköllun',
        bodyHtml: '<p>Halló</p>',
        createdByUserId: 'user-7',
        heartbeatAt,
        attachments: [
          { filename: 'x.pdf', s3Key: 'doe-imports/mail-attachment/x.pdf' },
        ],
      })
      uploadService.fetchObject.mockRejectedValue(new Error('NoSuchKey'))
      companyEmailModel.update.mockResolvedValue([1])
      recipientModel.findAll.mockResolvedValue([
        { id: 'row-a', companyId: 'a', companyName: 'A ehf.', company: null },
      ])
      recipientModel.update.mockResolvedValue([1])

      await service.resumeBatch('batch-1')

      // Conditional on the claim's heartbeat, then the rows get their entries.
      expect(companyEmailModel.update).toHaveBeenCalledWith(
        expect.objectContaining({ status: CompanyEmailStatusEnum.FAILED }),
        { where: { id: 'batch-1', heartbeatAt }, transaction: null },
      )
      expect(companyEmailModel.update).not.toHaveBeenCalledWith(
        expect.objectContaining({ status: CompanyEmailStatusEnum.COMPLETED }),
        expect.anything(),
      )
      expect(companyEventService.emitCustomEmailOutcome).toHaveBeenCalledWith(
        'a',
        expect.anything(),
        CompanyEventTypeEnum.CUSTOM_EMAIL_FAILED,
        'batch-1',
        'Innköllun',
        'user-7',
        expect.anything(),
      )
      expect(mailService.sendCustomEmail).not.toHaveBeenCalled()
    })

    it('sweeps no rows when another run took the batch over before the attachment exit', async () => {
      companyEmailModel.findOne.mockResolvedValueOnce({
        id: 'batch-1',
        status: CompanyEmailStatusEnum.SENDING,
        subject: 'Innköllun',
        bodyHtml: '<p>Halló</p>',
        createdByUserId: 'user-7',
        heartbeatAt: new Date(),
        attachments: [
          { filename: 'x.pdf', s3Key: 'doe-imports/mail-attachment/x.pdf' },
        ],
      })
      uploadService.fetchObject.mockRejectedValue(new Error('NoSuchKey'))
      companyEmailModel.update.mockResolvedValue([0])

      await service.resumeBatch('batch-1')

      expect(recipientModel.findAll).not.toHaveBeenCalled()
      expect(companyEventService.emitCustomEmailOutcome).not.toHaveBeenCalled()
    })
  })
})
