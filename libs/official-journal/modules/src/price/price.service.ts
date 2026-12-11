import { Op, Transaction } from 'sequelize'
import { Sequelize } from 'sequelize-typescript'

import { Inject, Injectable } from '@nestjs/common'
import { InjectModel } from '@nestjs/sequelize'

import { LogAndHandle, Transactional } from '@dmr.is/decorators'
import { type Logger, LOGGER_PROVIDER } from '@dmr.is/logging'
import {
  AdvertFeeType,
  Application,
  CaseFeeCalculationBody,
  CasePriceResponse,
  CaseStatusEnum,
  CaseTransaction,
  GetPaymentQuery,
  GetPaymentResponse,
  PaymentExpenses,
  TransactionFeeCodesResponse,
  UpdateCasePaymentBody,
  UpdateCasePriceBody,
} from '@dmr.is/shared-dto'
import { ResultWrapper } from '@dmr.is/types'
import {
  getBodyHTMLlength,
  getFastTrack,
  getHtmlTextLength,
  MAX_CHARACTER_HTML,
} from '@dmr.is/utils-server/serverUtils'

import { IAuthService } from '../auth/auth.service.interface'
import { TransactionFeeCodeMigrate } from '../case/migrations/transaction-fee-codes.migrate'
import {
  CaseAdditionModel,
  CaseModel,
  CaseStatusModel,
  CaseTransactionModel,
  TransactionFeeCodesModel,
} from '../case/models'
import {
  AdvertDepartmentModel,
  AdvertInvolvedPartyModel,
} from '../journal/models'
import { IPriceService } from './price.service.interface'

const LOGGING_CATEGORY = 'price-service'

/**
 * Deadline for a single call to the external fee service, covering token
 * acquisition, response headers and reading the body.
 */
const FEE_SERVICE_TIMEOUT_MS = 10_000

/**
 * The claim is posted to TBR when a case reaches ready-for-publishing, so from
 * then on the stored price must not change: it is what the advertiser was
 * charged. A rejected case is locked too, whether or not it got that far.
 */
const PRICE_LOCKED_STATUSES: Array<CaseStatusEnum> = [
  CaseStatusEnum.ReadyForPublishing,
  CaseStatusEnum.Published,
  CaseStatusEnum.Unpublished,
  CaseStatusEnum.Rejected,
]

type PriceByDepartmentResponse = Partial<Omit<CaseTransaction, 'id'>> & {
  expenses: PaymentExpenses[]
}

/**
 * The editor-set pricing values of a case: what the price calculator sends
 * when an editor saves, and what is stored on the case transaction afterwards.
 */
type CasePricingInputs = {
  customBodyLengthCount?: number | null
  imageTier?: string | null
  customBaseDocumentCount?: number | null
  customAdditionalDocCount?: number | null
  extraWorkCount?: number | null
}

/**
 * Service class for getting and calculating prices for applications and cases.
 * @implements IPriceService
 */
@Injectable()
export class PriceService implements IPriceService {
  constructor(
    @Inject(LOGGER_PROVIDER) private readonly logger: Logger,

    @InjectModel(CaseModel) private readonly caseModel: typeof CaseModel,

    @InjectModel(AdvertDepartmentModel)
    private readonly advertDepartmentModel: typeof AdvertDepartmentModel,

    @InjectModel(CaseTransactionModel)
    private readonly caseTransactionModel: typeof CaseTransactionModel,

    @Inject(IAuthService)
    private readonly authService: IAuthService,

    @InjectModel(TransactionFeeCodesModel)
    private readonly feeCodeModel: typeof TransactionFeeCodesModel,

    private readonly sequelize: Sequelize,
  ) {}

  /** The fee for an application the caller has already fetched. */
  // The application carries answers and national ids: never log it
  @LogAndHandle({ logArgs: false })
  @Transactional()
  async getFeeForApplication(
    application: Application,
    transaction?: Transaction,
  ): Promise<ResultWrapper<CasePriceResponse>> {
    // try {
    const isFastTrack = application.answers?.advert.requestedDate
      ? getFastTrack(new Date(application.answers?.advert.requestedDate))
          .fastTrack
      : false

    const additionsHtmlContentCount =
      application.answers.advert.additions &&
      application.answers.advert.additions.length > 0
        ? application.answers.advert.additions
            .map((item) => getHtmlTextLength(item?.content ?? ''))
            .reduce((acc, curr) => acc + curr, 0)
        : 0

    const transactionPrice = await this.getPriceByDepartmentSlug(
      {
        slug: application.answers.advert.department.slug,
        bodyLengthCount:
          getHtmlTextLength(application.answers?.advert.html) +
          additionsHtmlContentCount,
        isFastTrack,
      },
      transaction,
    )
    const price = transactionPrice.unwrap().price

    if (!price) {
      return ResultWrapper.err({
        code: 404,
        message: `No price found for <${application.id}>`,
        category: LOGGING_CATEGORY,
      })
    }
    return ResultWrapper.ok({ price })
  }

  /**
   * Deliberately not `@Transactional()`: opening a transaction here would hold
   * a connection for the duration of the external fee service call. The only
   * write, storing the price that was claimed, happens after the call returns.
   * Callers that are already inside a transaction (the publishing flow) still
   * pass theirs in.
   */
  @LogAndHandle()
  async postExternalPaymentByCaseId(
    caseId: string,
    transaction?: Transaction,
  ): Promise<ResultWrapper> {
    const caseLookup = await this.caseModel.findByPk(caseId, {
      attributes: ['id', 'caseNumber', 'html', 'fastTrack'],
      include: [
        {
          model: CaseTransactionModel,
        },
        {
          model: AdvertInvolvedPartyModel,
          attributes: ['id', 'nationalId'],
        },
        {
          model: AdvertDepartmentModel,
          attributes: ['id', 'slug'],
        },
        {
          model: CaseAdditionModel,
          attributes: ['id', 'content'],
        },
      ],
      transaction,
    })

    if (!caseLookup) {
      return ResultWrapper.err({
        code: 404,
        message: 'Case not found',
        category: LOGGING_CATEGORY,
      })
    }

    if (!caseLookup.transaction) {
      return ResultWrapper.err({
        code: 404,
        message: 'Case transaction not found',
        category: LOGGING_CATEGORY,
      })
    }

    const caseFeeCalculation = await this.getPriceByDepartmentSlug(
      this.feeCalculationBodyForCase(caseLookup, {
        customBodyLengthCount:
          caseLookup.transaction.customAdditionalCharacterCount,
        imageTier: caseLookup.transaction.imageTier,
        customBaseDocumentCount: caseLookup.transaction.customBaseCount,
        customAdditionalDocCount:
          caseLookup.transaction.customAdditionalDocCount,
        extraWorkCount: caseLookup.transaction.extraWorkCount,
      }),
      transaction,
    )

    const feeCalculation = caseFeeCalculation.unwrap()

    const claim = await this.postExternalPayment(caseId, {
      id: caseLookup.transaction.id,
      chargeBase: caseLookup.caseNumber,
      Expenses: feeCalculation.expenses,
      debtorNationalId: caseLookup.involvedParty.nationalId,
      extra: caseLookup.transaction.subject
        ? [
            {
              name: 'tilvisun', // 'tilvisun' is needed as name for correct display in TBR.
              value: caseLookup.transaction.subject,
            },
          ]
        : undefined,
    })

    if (!claim.result.ok) {
      return claim
    }

    // The claim is recalculated above, so store the price TBR now holds: a
    // case priced before a fee rule changed would otherwise show the editor
    // one amount while TBR has another. The claim exists either way, so a
    // failed write must not report it as failed.
    const caseTransactionId = caseLookup.transaction.id
    const storeClaimedPrice = (t?: Transaction) =>
      this.caseTransactionModel.update(
        { price: feeCalculation.price, feeCodes: feeCalculation.feeCodes },
        { where: { id: caseTransactionId }, transaction: t },
      )
    try {
      // A failed statement aborts the whole Postgres transaction, so inside
      // the caller's transaction the write runs in a savepoint: a failure
      // then rolls back only this write, and the caller's status change
      // still commits instead of retrying the claim on the next attempt.
      await (transaction
        ? this.sequelize.transaction({ transaction }, storeClaimedPrice)
        : storeClaimedPrice())
    } catch (error) {
      this.logger.error(
        `price.service.postExternalPaymentByCaseId, claim posted but the stored price was not updated<${caseLookup.caseNumber}>`,
        {
          category: LOGGING_CATEGORY,
          error: error instanceof Error ? error.message : String(error),
        },
      )
    }

    return claim
  }

  @LogAndHandle()
  @Transactional()
  async updateCasePriceByCaseId(
    caseId: string,
    body: UpdateCasePriceBody,
    transaction?: Transaction,
  ): Promise<ResultWrapper> {
    const caseLookup = await this.caseModel.findByPk(caseId, {
      attributes: [
        'id',
        'html',
        'requestedPublicationDate',
        'fastTrack',
        'caseNumber',
      ],
      include: [
        {
          model: CaseStatusModel,
          attributes: ['id', 'title'],
        },
        {
          model: AdvertDepartmentModel,
          attributes: ['id', 'slug'],
        },
        {
          model: CaseAdditionModel,
          attributes: ['id', 'content'],
        },
      ],
      transaction,
    })

    if (!caseLookup) {
      return ResultWrapper.err({
        code: 404,
        message: 'Case not found',
        category: LOGGING_CATEGORY,
      })
    }

    if (PRICE_LOCKED_STATUSES.includes(caseLookup.status.title)) {
      return ResultWrapper.err({
        code: 400,
        message: `The price of case<${caseId}> is locked from ready-for-publishing on`,
        category: LOGGING_CATEGORY,
      })
    }

    const feeCalculationBody = this.feeCalculationBodyForCase(caseLookup, body)
    const characterLength = feeCalculationBody.bodyLengthCount

    const caseFeeCalculation = await this.getPriceByDepartmentSlug(
      feeCalculationBody,
      transaction,
    )

    const feeCalculation = caseFeeCalculation.unwrap()

    const [caseTransaction] = await this.caseTransactionModel.upsert(
      {
        caseId,
        externalReference: caseLookup.caseNumber,
        price: feeCalculation.price,
        customBaseCount: body.customBaseDocumentCount ?? null,
        customAdditionalDocCount: body.customAdditionalDocCount ?? null,
        customAdditionalCharacterCount: characterLength ?? null,
        extraWorkCount: body.extraWorkCount ?? null,
        feeCodes: feeCalculation.feeCodes,
        imageTier: body.imageTier ?? null,
        subject: body.subject ?? null,
      },
      { transaction, conflictFields: ['case_id'] },
    )

    await this.caseModel.update(
      { transactionId: caseTransaction.id },
      { where: { id: caseId }, transaction },
    )
    return ResultWrapper.ok()
  }

  /**
   * The one place a case and its pricing inputs become fee-calculation input.
   * Saving the price and posting the TBR claim both go through here, so the
   * claim cannot be built from different inputs than the stored price.
   */
  private feeCalculationBodyForCase(
    caseLookup: CaseModel,
    inputs: CasePricingInputs,
  ): CaseFeeCalculationBody {
    const additionsHtmlContentCount = (caseLookup.additions ?? [])
      .map((item) => getHtmlTextLength(item?.content ?? ''))
      .reduce((acc, curr) => acc + curr, 0)

    const bodyLengthCount =
      inputs.customBodyLengthCount ||
      getBodyHTMLlength(
        getHtmlTextLength(caseLookup.html),
        additionsHtmlContentCount,
        inputs.customAdditionalDocCount,
      )

    return {
      slug: caseLookup.department.slug,
      isFastTrack: caseLookup.fastTrack,
      bodyLengthCount,
      imageTier: inputs.imageTier ?? undefined,
      baseDocumentCount: inputs.customBaseDocumentCount ?? undefined,
      additionalDocCount: inputs.customAdditionalDocCount ?? undefined,
      extraWorkCount: inputs.extraWorkCount ?? undefined,
    }
  }

  @LogAndHandle()
  @Transactional()
  private async getPriceByDepartmentSlug(
    body: CaseFeeCalculationBody,
    transaction?: Transaction,
  ): Promise<ResultWrapper<PriceByDepartmentResponse>> {
    const feeCodes = await this.feeCodeModel.findAndCountAll({
      distinct: true,
      attributes: ['id', 'feeCode', 'feeType', 'value', 'description'],
      where: {
        department: {
          [Op.eq]: body.slug,
        },
      },
      transaction,
    })

    const fees = feeCodes.rows.map((feeCode) =>
      TransactionFeeCodeMigrate(feeCode),
    )
    const baseFee = fees.find((fee) => fee.feeType === AdvertFeeType.Base)
    const additionalDocFee = fees.find(
      (fee) => fee.feeType === AdvertFeeType.AdditionalDoc,
    )
    const baseModifierFee = fees.find(
      (fee) => fee.feeType === AdvertFeeType.BaseModifier,
    )

    const customMultiplierFee = fees.find(
      (fee) => fee.feeType === AdvertFeeType.CustomMultiplier,
    )

    const imageTierFee = fees.find((fee) => fee.feeCode === body.imageTier)
    const fastTrackModifier = fees.find(
      (fee) => fee.feeType === AdvertFeeType.FastTrack,
    )

    if (!baseFee) {
      return ResultWrapper.err({
        category: LOGGING_CATEGORY,
        code: 500,
        message: 'Base fee not found',
      })
    }

    let characterFee = 0
    let additionalDocPrice = 0
    let imageTierPrice = 0
    let baseTransactionFee = baseFee.value
    let charactersOverBaseMax = 0
    let baseCount = 0
    const usedFeeCodes = []
    const expenses: PaymentExpenses[] = []

    const characterLength = body.bodyLengthCount

    if (
      baseModifierFee?.value && // BASE_MODIFIER is only for B-department
      characterLength &&
      characterLength > MAX_CHARACTER_HTML
    ) {
      // B-department
      charactersOverBaseMax = characterLength - MAX_CHARACTER_HTML
      characterFee = Math.round(baseModifierFee.value * charactersOverBaseMax)
      baseTransactionFee = baseFee.value + characterFee
      usedFeeCodes.push(baseModifierFee.feeCode)
      usedFeeCodes.push(baseFee.feeCode)
      baseCount = charactersOverBaseMax

      expenses.push({
        FeeCode: baseFee.feeCode,
        Reference: baseFee.description,
        Quantity: 1,
        UnitPrice: baseFee.value,
        Sum: baseFee.value,
      })

      expenses.push({
        FeeCode: baseModifierFee.feeCode,
        Reference: baseModifierFee.description,
        Quantity: charactersOverBaseMax,
        UnitPrice: baseModifierFee?.value,
        Sum: characterFee,
      })
    } else if (body.baseDocumentCount && body.baseDocumentCount > 1) {
      // A and C department
      baseTransactionFee = Math.round(baseFee.value * body.baseDocumentCount)
      baseCount = body.baseDocumentCount

      usedFeeCodes.push(baseFee.feeCode)
      expenses.push({
        FeeCode: baseFee.feeCode,
        Reference: baseFee.description,
        Quantity: body.baseDocumentCount,
        UnitPrice: baseFee.value,
        Sum: baseTransactionFee,
      })
    } else {
      // No extra document & no extra charachers over base max. (Could be A, B or C department).
      usedFeeCodes.push(baseFee.feeCode)
      expenses.push({
        FeeCode: baseFee.feeCode,
        Reference: baseFee.description,
        Quantity: 1,
        UnitPrice: baseFee.value,
        Sum: baseFee.value,
      })
    }

    if (
      body.additionalDocCount &&
      body.additionalDocCount > 0 &&
      additionalDocFee?.value
    ) {
      additionalDocPrice = Math.round(
        body.additionalDocCount * additionalDocFee.value,
      )
      usedFeeCodes.push(additionalDocFee.feeCode)
      expenses.push({
        FeeCode: additionalDocFee.feeCode,
        Reference: additionalDocFee.description,
        Quantity: body.additionalDocCount,
        UnitPrice: additionalDocFee.value,
        Sum: additionalDocPrice,
      })
    }

    if (imageTierFee?.value) {
      imageTierPrice = imageTierFee.value
      usedFeeCodes.push(imageTierFee.feeCode)
      expenses.push({
        FeeCode: imageTierFee.feeCode,
        Reference: imageTierFee.description,
        Quantity: 1,
        UnitPrice: imageTierFee.value,
        Sum: imageTierFee.value,
      })
    }

    // Both surcharges are charged on everything before them: base fee +
    // character fee + additional documents + image fee. They sit side by side
    // rather than compounding (confirmed with the client, 2026-12-11).
    const surchargeBase =
      baseTransactionFee + additionalDocPrice + imageTierPrice

    if (fastTrackModifier?.value && body.isFastTrack) {
      usedFeeCodes.push(fastTrackModifier.feeCode)
      const fastTrackPrice = Math.round(
        surchargeBase * (fastTrackModifier.value - 1),
      )
      expenses.push({
        FeeCode: fastTrackModifier.feeCode,
        Reference: fastTrackModifier.description,
        Quantity: 1,
        UnitPrice: fastTrackPrice,
        Sum: fastTrackPrice,
      })
    }

    if (customMultiplierFee?.feeCode && body.extraWorkCount) {
      usedFeeCodes.push(customMultiplierFee.feeCode)
      // Extra work is a percentage
      const extraWorkPrice = Math.round(
        (surchargeBase * body.extraWorkCount) / 100,
      )
      expenses.push({
        FeeCode: customMultiplierFee.feeCode,
        Reference: customMultiplierFee.description,
        Quantity: 1,
        UnitPrice: extraWorkPrice,
        Sum: extraWorkPrice,
      })
    }

    // The price is the sum of the lines sent to TBR, so the two cannot differ
    const price = expenses.reduce((total, expense) => total + expense.Sum, 0)

    return ResultWrapper.ok({
      price,
      customBaseCount: baseCount ?? null,
      customDocCount: body.additionalDocCount ?? null,
      feeCodes: usedFeeCodes,
      imageTier: body.imageTier ?? null,
      expenses,
    })
  }

  // Payment section:

  @LogAndHandle()
  private async postExternalPayment(
    caseId: string,
    body: UpdateCasePaymentBody,
  ): Promise<ResultWrapper> {
    if (!process.env.FEE_SERVICE_CRED) {
      return ResultWrapper.err({
        category: LOGGING_CATEGORY,
        code: 500,
        message: 'Fee service credentials not found',
      })
    }

    const credentials = btoa(process.env.FEE_SERVICE_CRED)
    const res = await this.authService.xroadFetch(
      `${process.env.XROAD_FJS_PATH}/claim`,
      {
        method: 'POST',
        signal: AbortSignal.timeout(FEE_SERVICE_TIMEOUT_MS),
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Basic ${credentials}`,
        },
        body: JSON.stringify({
          UUID: body.id,
          office: process.env.FEE_SERVICE_OFFICE_ID,
          chargeCategory: process.env.FEE_SERVICE_CHARGE_CATEGORY,
          chargeBase: body.chargeBase,
          Expenses: body.Expenses,
          debtorNationalId: body.debtorNationalId,
          employeeNationalId: body.debtorNationalId,
          extraData: body.extra,
        }),
      },
    )

    if (!res.ok) {
      const jsonResponse = await res.json()
      const errorStatus = jsonResponse?.error
      this.logger.error(
        `price.service.postExternalPayment, could not post payment<${body.chargeBase}>`,
        {
          statusCode: res.status,
          category: LOGGING_CATEGORY,
          statusText: res.statusText,
          error: jsonResponse?.error,
          detail: errorStatus?.detail,
          expenses: body.Expenses,
        },
      )
      return ResultWrapper.err({
        code: res.status,
        message: `Payment post <${body.chargeBase}> error`,
      })
    }

    return ResultWrapper.ok()
  }

  @LogAndHandle()
  async getExternalPaymentStatus(
    parameters: GetPaymentQuery,
  ): Promise<ResultWrapper<GetPaymentResponse>> {
    if (!process.env.FEE_SERVICE_CRED) {
      return ResultWrapper.err({
        category: LOGGING_CATEGORY,
        code: 500,
        message: 'Fee service credentials not found',
      })
    }

    const caseLookup = await this.caseModel.findByPk(parameters.caseId, {
      attributes: ['id', 'caseNumber'],
      include: [
        {
          model: AdvertInvolvedPartyModel,
          attributes: ['id', 'nationalId'],
        },
      ],
    })

    if (!caseLookup) {
      return ResultWrapper.err({
        code: 404,
        message: 'Case not found for payment status',
        category: LOGGING_CATEGORY,
      })
    }

    const debtorNationalId = caseLookup.involvedParty.nationalId

    const credentials = btoa(process.env.FEE_SERVICE_CRED)
    const res = await this.authService.xroadFetch(
      `${process.env.XROAD_FJS_PATH}/claim/${debtorNationalId}?office=${process.env.FEE_SERVICE_OFFICE_ID}&chargeCategory=${process.env.FEE_SERVICE_CHARGE_CATEGORY}&chargeBase=${caseLookup.caseNumber}`,
      {
        method: 'GET',
        signal: AbortSignal.timeout(FEE_SERVICE_TIMEOUT_MS),
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Basic ${credentials}`,
        },
      },
    )

    if (res.status === 404) {
      const jsonResponse = await res.json()
      const errorStatus = jsonResponse?.error
      this.logger.warn(
        `price.service.getExternalPaymentStatus, payment not found for case: ${caseLookup.caseNumber}`,
        {
          statusCode: res.status,
          error: jsonResponse?.error,
          detail: errorStatus?.detail,
        },
      )
      return ResultWrapper.ok({
        paid: false,
        created: false,
        capital: 0,
        canceled: false,
      })
    }

    if (!res.ok) {
      const jsonResponse = await res.json()
      const errorStatus = jsonResponse?.error
      this.logger.error(
        `price.service.getExternalPaymentStatus, could not get payment<${parameters.caseId}>`,
        {
          statusCode: res.status,
          category: LOGGING_CATEGORY,
          statusText: res?.statusText,
          error: jsonResponse?.error,
          detail: errorStatus?.detail,
        },
      )
      return ResultWrapper.err({
        code: res.status,
        message: `Payment status <${parameters.caseId}> error`,
      })
    }

    const jsonResponse = await res.json()
    const paymentStatus = jsonResponse.result

    return ResultWrapper.ok({
      created: true,
      capital: paymentStatus.capital,
      canceled: paymentStatus.canceled,
      paid: paymentStatus.capital === 0 && paymentStatus.canceled === false,
    })
  }

  @LogAndHandle()
  @Transactional()
  async getAllFeeCodes(
    transaction?: Transaction,
  ): Promise<ResultWrapper<TransactionFeeCodesResponse>> {
    const feeCodes = await this.feeCodeModel.findAndCountAll({
      distinct: true,
      transaction,
    })

    if (!feeCodes) {
      return ResultWrapper.err({
        category: LOGGING_CATEGORY,
        code: 404,
        message: 'FIXED fee codes not found',
      })
    }

    const migratedFeeCodes = feeCodes.rows.map((feeCode) =>
      TransactionFeeCodeMigrate(feeCode),
    )

    return ResultWrapper.ok({ codes: migratedFeeCodes })
  }
}
