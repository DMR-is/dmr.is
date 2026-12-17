import { UpdateCasePriceBody } from '@dmr.is/shared-dto'
import { ResultWrapper } from '@dmr.is/types'

import { CaseService } from '../case/case.service'
import { PriceService } from './price.service'

describe('case payment status isolation', () => {
  const originalEnv = process.env
  const logger = { warn: jest.fn(), error: jest.fn() }
  const caseModel = {
    findByPk: jest.fn().mockResolvedValue({
      caseNumber: '2026-1',
      involvedParty: { nationalId: '1234567890' },
    }),
  }
  const sequelize = { transaction: jest.fn() }
  const authService = { xroadFetch: jest.fn() }
  let service: CaseService

  beforeEach(() => {
    process.env = { ...originalEnv, FEE_SERVICE_CRED: 'test:credentials' }
    const priceService = Object.assign(Object.create(PriceService.prototype), {
      logger,
      caseModel,
      sequelize,
      authService,
    }) as PriceService
    service = Object.assign(Object.create(CaseService.prototype), {
      priceService,
      sequelize,
    }) as CaseService
  })

  afterEach(() => {
    process.env = originalEnv
  })

  it.each([
    [
      200,
      { result: { capital: 0, canceled: false } },
      { created: true, paid: true, capital: 0, canceled: false },
    ],
    [
      200,
      { result: { capital: 100, canceled: false } },
      { created: true, paid: false, capital: 100, canceled: false },
    ],
    [404, {}, { created: false, paid: false, capital: 0, canceled: false }],
  ])(
    'preserves payment semantics for HTTP %s',
    async (status, body, expected) => {
      authService.xroadFetch.mockResolvedValue(
        new Response(JSON.stringify(body), { status }),
      )
      const result = await service.getCasePaymentStatus({ caseId: 'case-id' })
      expect(result.unwrap()).toEqual(expected)
      expect(sequelize.transaction).not.toHaveBeenCalled()
      expect(caseModel.findByPk.mock.calls[0][1]).not.toHaveProperty(
        'transaction',
      )
    },
  )

  it('bounds stalled response bodies without holding a database transaction', async () => {
    const controller = new AbortController()
    const timeout = jest
      .spyOn(AbortSignal, 'timeout')
      .mockReturnValue(controller.signal)
    let readingBody!: () => void
    const started = new Promise<void>((resolve) => {
      readingBody = resolve
    })
    authService.xroadFetch.mockImplementation(
      async (_url, options: RequestInit) => ({
        status: 200,
        ok: true,
        json: () =>
          new Promise((_, reject) => {
            options.signal?.addEventListener(
              'abort',
              () => reject(options.signal?.reason),
              { once: true },
            )
            readingBody()
          }),
      }),
    )
    const pending = service.getCasePaymentStatus({ caseId: 'case-id' })
    await started
    expect(timeout).toHaveBeenCalledWith(10_000)
    expect(sequelize.transaction).not.toHaveBeenCalled()
    controller.abort(new Error('deadline exceeded'))
    const result = await pending
    expect(() => result.unwrap()).toThrow()
  })

  it('returns a service failure as an error, not an unpaid result', async () => {
    authService.xroadFetch.mockResolvedValue(
      new Response('{}', { status: 503 }),
    )
    const result = await service.getCasePaymentStatus({ caseId: 'case-id' })
    expect(() => result.unwrap()).toThrow()
  })
})

describe('external payment creation isolation', () => {
  const originalEnv = process.env
  const logger = { warn: jest.fn(), error: jest.fn() }
  const caseTransactionModel = { update: jest.fn() }
  const caseModel = {
    findByPk: jest.fn().mockResolvedValue({
      id: 'case-id',
      caseNumber: '2026-1',
      html: '<p>advert</p>',
      fastTrack: false,
      additions: [],
      department: { slug: 'a-deild' },
      involvedParty: { nationalId: '1234567890' },
      transaction: {
        id: 'transaction-id',
        customAdditionalCharacterCount: 100,
        customAdditionalDocCount: 0,
        customBaseCount: 0,
        imageTier: null,
        subject: null,
      },
    }),
  }
  const sequelize = {
    transaction: jest.fn<
      Promise<unknown>,
      [unknown, (t: unknown) => Promise<unknown>]
    >(),
  }
  const authService = { xroadFetch: jest.fn() }
  let service: PriceService

  beforeEach(() => {
    process.env = { ...originalEnv, FEE_SERVICE_CRED: 'test:credentials' }
    authService.xroadFetch.mockResolvedValue(
      new Response('{}', { status: 200 }),
    )
    service = Object.assign(Object.create(PriceService.prototype), {
      logger,
      caseModel,
      caseTransactionModel,
      sequelize,
      authService,
      getPriceByDepartmentSlug: jest
        .fn()
        .mockResolvedValue({ unwrap: () => ({ expenses: [] }) }),
    }) as PriceService
  })

  afterEach(() => {
    process.env = originalEnv
  })

  it('bounds the external call without opening a database transaction', async () => {
    const timeout = jest.spyOn(AbortSignal, 'timeout')

    const result = await service.postExternalPaymentByCaseId('case-id')

    expect(() => result.unwrap()).not.toThrow()
    expect(sequelize.transaction).not.toHaveBeenCalled()
    expect(caseModel.findByPk.mock.calls[0][1].transaction).toBeUndefined()
    expect(timeout).toHaveBeenCalledWith(10_000)
    expect(authService.xroadFetch.mock.calls[0][1].signal).toBeInstanceOf(
      AbortSignal,
    )
  })

  it("stores the price in a savepoint of the caller's transaction when the publishing flow supplies one", async () => {
    const transaction = { publishing: true } as never
    const savepoint = { savepoint: true }
    sequelize.transaction.mockImplementation(async (_options, write) => {
      // The savepoint opens only once the claim is posted.
      expect(authService.xroadFetch).toHaveBeenCalledTimes(1)
      return write(savepoint)
    })

    await service.postExternalPaymentByCaseId('case-id', transaction)

    expect(caseModel.findByPk.mock.calls[0][1].transaction).toBe(transaction)
    expect(sequelize.transaction).toHaveBeenCalledTimes(1)
    expect(sequelize.transaction.mock.calls[0][0]).toEqual({ transaction })
    expect(caseTransactionModel.update.mock.calls[0][1].transaction).toBe(
      savepoint,
    )
  })

  it("reports the claim as sent when the savepoint write fails inside the caller's transaction", async () => {
    const transaction = { publishing: true } as never
    sequelize.transaction.mockImplementation(async (_options, write) =>
      write({}),
    )
    caseTransactionModel.update.mockRejectedValueOnce(
      new Error('connection lost'),
    )

    const result = await service.postExternalPaymentByCaseId(
      'case-id',
      transaction,
    )

    expect(() => result.unwrap()).not.toThrow()
    expect(logger.error).toHaveBeenCalled()
  })

  it('leaves the stored price alone when TBR rejects the claim', async () => {
    authService.xroadFetch.mockResolvedValue(
      new Response('{}', { status: 409 }),
    )

    const result = await service.postExternalPaymentByCaseId('case-id')

    expect(() => result.unwrap()).toThrow()
    expect(caseTransactionModel.update).not.toHaveBeenCalled()
  })
})

const MAX_CHARACTER_HTML = 1000

type FeeRow = {
  feeCode: string
  feeType: string
  value: number
  description: string
}

const withIds = (department: string, rows: Array<FeeRow>) =>
  rows.map((fee, i) => ({ ...fee, id: `${department}-${i}`, department }))

// As seeded, and as in production for these departments
const aDeildFees = withIds('a-deild', [
  { feeCode: 'A101', feeType: 'BASE', value: 4_000, description: 'Grunngjald' },
  {
    feeCode: 'A104',
    feeType: 'ADDITIONAL_DOC',
    value: 15_000,
    description: 'Viðbótarskjöl',
  },
  {
    feeCode: 'A106',
    feeType: 'CUSTOM_MULTIPLIER',
    value: 0, // the editor supplies the percentage
    description: 'Álag vegna mikillar vinnu við mál',
  },
  {
    feeCode: 'A107',
    feeType: 'FAST_TRACK',
    value: 1.8,
    description: 'Upphæð vegna flýtibirtingar',
  },
])

const bDeildFees = withIds('b-deild', [
  { feeCode: 'B101', feeType: 'BASE', value: 9_000, description: 'Grunngjald' },
  {
    feeCode: 'B102',
    feeType: 'BASE_MODIFIER',
    value: 2,
    description: '% yfir grunngjald',
  },
  {
    feeCode: 'B104',
    feeType: 'ADDITIONAL_DOC',
    value: 15_000,
    description: 'Viðbótarskjöl',
  },
  {
    feeCode: 'B106',
    feeType: 'CUSTOM_MULTIPLIER',
    value: 0,
    description: 'Álag vegna mikillar vinnu við mál',
  },
  {
    feeCode: 'B107',
    feeType: 'FAST_TRACK',
    value: 1.8,
    description: 'Upphæð vegna flýtibirtingar',
  },
  {
    feeCode: 'B108',
    feeType: 'IMAGE_TIER',
    value: 5_000,
    description: '1-5 myndir í máli',
  },
])

/**
 * Drives the price service through its two public pricing paths with the
 * models faked: `updateCasePriceByCaseId` (an editor saves the price
 * calculator) and `postExternalPaymentByCaseId` (the claim posted to TBR when
 * the case moves to ready-for-publishing).
 */
const buildPricingService = (
  department: 'a-deild' | 'b-deild',
  fastTrack: boolean,
) => {
  const fees = department === 'a-deild' ? aDeildFees : bDeildFees
  const caseRow = {
    id: 'case-id',
    caseNumber: '2026-1',
    html: '<p>advert</p>',
    fastTrack,
    additions: [],
    status: { title: 'Grunnvinnsla' },
    department: { slug: department },
    involvedParty: { nationalId: '1234567890' },
    transaction: undefined as unknown,
  }
  const caseTransactionModel = {
    upsert: jest.fn().mockImplementation(async (row) => {
      caseRow.transaction = { ...row, id: 'transaction-id' }
      return [caseRow.transaction]
    }),
    update: jest.fn(),
  }
  const authService = {
    xroadFetch: jest
      .fn()
      .mockResolvedValue(new Response('{}', { status: 200 })),
  }
  const logger = { warn: jest.fn(), error: jest.fn(), debug: jest.fn() }
  const service = Object.assign(Object.create(PriceService.prototype), {
    logger,
    caseModel: {
      findByPk: jest.fn().mockImplementation(async () => caseRow),
      update: jest.fn(),
    },
    caseTransactionModel,
    feeCodeModel: {
      findAndCountAll: jest
        .fn()
        .mockResolvedValue({ rows: fees, count: fees.length }),
    },
    authService,
    sequelize: {
      transaction: jest
        .fn()
        .mockResolvedValue({ commit: jest.fn(), rollback: jest.fn() }),
    },
  }) as PriceService

  const savePrice = async (body: UpdateCasePriceBody) =>
    ResultWrapper.unwrap(await service.updateCasePriceByCaseId('case-id', body))
  const postClaim = async () =>
    ResultWrapper.unwrap(await service.postExternalPaymentByCaseId('case-id'))

  const storedPrice = () =>
    (caseRow.transaction as { price: number } | undefined)?.price
  const claimLines = (): Array<{ FeeCode: string; Sum: number }> =>
    JSON.parse(authService.xroadFetch.mock.calls[0][1].body).Expenses
  const claimedTotal = () =>
    claimLines().reduce((total, line) => total + line.Sum, 0)

  return {
    service,
    caseRow,
    logger,
    savePrice,
    postClaim,
    storedPrice,
    claimLines,
    claimedTotal,
    caseTransactionModel,
  }
}

describe('stored case price and the TBR claim agree', () => {
  const originalEnv = process.env

  beforeEach(() => {
    process.env = { ...originalEnv, FEE_SERVICE_CRED: 'test:credentials' }
  })

  afterEach(() => {
    process.env = originalEnv
  })

  it.each([
    ['no surcharges', false, {}],
    ['fast track only', true, {}],
    ['extra work only', false, { extraWorkCount: 50 }],
    ['fast track and extra work', true, { extraWorkCount: 50 }],
    [
      'fast track, extra work and an additional document',
      true,
      { extraWorkCount: 50, customAdditionalDocCount: 1 },
    ],
  ])('charges the stored price with %s', async (_label, fastTrack, body) => {
    const pricing = buildPricingService('a-deild', fastTrack)

    await pricing.savePrice(body)
    await pricing.postClaim()

    expect(pricing.storedPrice()).toBeGreaterThan(0)
    expect(pricing.claimedTotal()).toBe(pricing.storedPrice())
  })

  it.each(['Tilbúið', 'Útgefið', 'Tekið úr birtingu', 'Birtingu hafnað'])(
    'refuses to reprice a case in %s, once its claim is sent',
    async (status) => {
      const pricing = buildPricingService('a-deild', true)
      pricing.caseRow.status.title = status

      const result = await pricing.service.updateCasePriceByCaseId('case-id', {
        customAdditionalDocCount: 1,
      })

      expect(() => result.unwrap()).toThrow()
      expect(pricing.caseTransactionModel.upsert).not.toHaveBeenCalled()
    },
  )

  it('reports a posted claim as sent even when storing its price fails', async () => {
    const pricing = buildPricingService('a-deild', true)
    await pricing.savePrice({ customAdditionalDocCount: 1 })
    pricing.caseTransactionModel.update.mockRejectedValue(
      new Error('connection lost'),
    )

    const result = await pricing.service.postExternalPaymentByCaseId('case-id')

    expect(() => result.unwrap()).not.toThrow()
    expect(pricing.logger.error).toHaveBeenCalled()
  })

  it('keeps the stored price in step with the claim it posts', async () => {
    const pricing = buildPricingService('a-deild', true)

    await pricing.savePrice({ customAdditionalDocCount: 1 })
    await pricing.postClaim()

    expect(pricing.caseTransactionModel.update).toHaveBeenCalledWith(
      expect.objectContaining({ price: pricing.claimedTotal() }),
      expect.objectContaining({ where: { id: 'transaction-id' } }),
    )
  })
})

/**
 * The fee rule, as the client confirmed it on 2026-12-11 against a TBR claim
 * from the previous system: fast track and extra work are each charged on
 * base fee + character fee + additional documents + image fee, side by side.
 */
describe('the fee rule', () => {
  const originalEnv = process.env

  beforeEach(() => {
    process.env = { ...originalEnv, FEE_SERVICE_CRED: 'test:credentials' }
  })

  afterEach(() => {
    process.env = originalEnv
  })

  // B-deild, 796 characters over the base allowance, one additional document
  const referenceCase = {
    customBodyLengthCount: MAX_CHARACTER_HTML + 796,
    customAdditionalDocCount: 1,
  }

  it('charges fast track on base + characters + additional documents', async () => {
    const pricing = buildPricingService('b-deild', true)

    await pricing.savePrice(referenceCase)
    await pricing.postClaim()

    expect(pricing.claimLines()).toEqual([
      expect.objectContaining({ FeeCode: 'B101', Sum: 9_000 }),
      expect.objectContaining({ FeeCode: 'B102', Sum: 1_592 }),
      expect.objectContaining({ FeeCode: 'B104', Sum: 15_000 }),
      expect.objectContaining({ FeeCode: 'B107', Sum: 20_474 }),
    ])
    expect(pricing.storedPrice()).toBe(46_066)
  })

  it('adds extra work beside fast track, not on top of it', async () => {
    const pricing = buildPricingService('b-deild', true)

    await pricing.savePrice({ ...referenceCase, extraWorkCount: 50 })
    await pricing.postClaim()

    expect(pricing.claimLines()).toContainEqual(
      expect.objectContaining({ FeeCode: 'B106', Sum: 12_796 }),
    )
    expect(pricing.storedPrice()).toBe(58_862)
  })

  it('charges the surcharges on the image fee too', async () => {
    const pricing = buildPricingService('b-deild', true)

    await pricing.savePrice({
      ...referenceCase,
      imageTier: 'B108',
      extraWorkCount: 50,
    })
    await pricing.postClaim()

    // Subtotal 30,592 (25,592 + 5,000 for images)
    expect(pricing.claimLines()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ FeeCode: 'B108', Sum: 5_000 }),
        expect.objectContaining({ FeeCode: 'B107', Sum: 24_474 }),
        expect.objectContaining({ FeeCode: 'B106', Sum: 15_296 }),
      ]),
    )
    expect(pricing.storedPrice()).toBe(30_592 + 24_474 + 15_296)
  })
})
