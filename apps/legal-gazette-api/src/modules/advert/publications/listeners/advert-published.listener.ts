import { Sequelize } from 'sequelize-typescript'

import { Inject, Injectable } from '@nestjs/common'
import { OnEvent } from '@nestjs/event-emitter'
import { InjectModel } from '@nestjs/sequelize'

import { escapeHtml } from '@dmr.is/legal-gazette-html'
import { type Logger, LOGGER_PROVIDER } from '@dmr.is/logging'
import { IAWSService } from '@dmr.is/shared-modules'
import { withRetry } from '@dmr.is/utils-server/withRetry'

import { LegalGazetteEvents } from '#src/core/constants'
import { AdvertVersionEnum } from '#src/core/enums/advert-version.enum'
import { AdvertModel } from '#src/models/advert.model'
import {
  TBRTransactionModel,
  TBRTransactionStatus,
  TBRTransactionType,
} from '#src/models/tbr-transactions.model'
import { IPriceCalculatorService } from '#src/modules/advert/calculator/price-calculator.service.interface'
import { PdfService } from '#src/modules/advert/pdf/pdf.service'
import { ITBRService } from '#src/modules/tbr/tbr.service.interface'

import { AdvertPublishedEvent } from '../events/advert-published.event'

const LOGGING_CONTEXT = 'AdvertPublishedListener'

@Injectable()
export class AdvertPublishedListener {
  constructor(
    @Inject(LOGGER_PROVIDER) private readonly logger: Logger,
    @Inject(IAWSService) private readonly sesService: IAWSService,
    @Inject(PdfService) private readonly pdfService: PdfService,
    @Inject(IPriceCalculatorService)
    private readonly priceCalculatorService: IPriceCalculatorService,
    @Inject(ITBRService) private readonly tbrService: ITBRService,
    @InjectModel(TBRTransactionModel)
    private readonly tbrTransactionModel: typeof TBRTransactionModel,
    @InjectModel(AdvertModel)
    private readonly advertModel: typeof AdvertModel,
    private readonly sequelize: Sequelize,
  ) {}

  @OnEvent(LegalGazetteEvents.ADVERT_PUBLISHED, { suppressErrors: false })
  async createTBRTransaction({ advert, publication }: AdvertPublishedEvent) {
    if (publication.version !== AdvertVersionEnum.A) return

    this.logger.info('Creating TBR transaction for advert', {
      advertId: advert.id,
      context: LOGGING_CONTEXT,
      advert: advert, // While we debug the publish error
      publication: publication, // -- || --
    })

    // No lock of its own: this runs inside the publish transaction (CLS),
    // which took the advert row lock first (`lockAdvertRow`) and holds it
    // until commit.
    // A concurrent foreclosure property change locks the same row first, so
    // it either commits before this reads `feeQuantity` or waits until
    // `transactionId` below is committed and then leaves the quantity alone.
    // A separate transaction here would wait on that lock and hang the publish.
    const { feeCodeId, paymentData } =
      await this.priceCalculatorService.getPaymentData(advert.id)

    // expenses is treated as an array
    // but we only support one expense per advert for now
    if (paymentData.expenses.length === 0) {
      this.logger.warn(
        'No expenses found for advert, skipping TBR transaction creation',
        { advertId: advert.id, context: LOGGING_CONTEXT },
      )
      return
    }

    const expenses = paymentData.expenses[0]

    try {
      const tbrTransaction = await this.tbrTransactionModel.create({
        transactionType: TBRTransactionType.ADVERT,
        feeCodeId: feeCodeId,
        feeCodeMultiplier: expenses.quantity,
        totalPrice: expenses.sum,
        chargeCategory: paymentData.chargeCategory,
        chargeBase: paymentData.chargeBase,
        debtorNationalId: paymentData.debtorNationalId,
        status: TBRTransactionStatus.PENDING,
      })

      // Update the advert with the transaction reference
      await this.advertModel.update(
        { transactionId: tbrTransaction.id },
        { where: { id: advert.id } },
      )
      // Step 2: Call TBR API with retry logic (external call - cannot be rolled back)
      try {
        await withRetry(() => this.tbrService.postPayment(paymentData), {
          maxRetries: 2,
          baseDelayMs: 300,
          maxDelayMs: 2000,
          onRetry: (attempt, error) => {
            this.logger.warn(`TBR payment retry attempt ${attempt}`, {
              error: error.message,
              advertId: advert.id,
              transactionId: tbrTransaction.id,
              context: LOGGING_CONTEXT,
            })
          },
        })

        this.logger.info('TBR payment posted successfully', {
          advertId: advert.id,
          transactionId: tbrTransaction.id,
          context: LOGGING_CONTEXT,
        })

        // Update transaction record to CONFIRMED after successful TBR call

        await this.tbrTransactionModel.update(
          { status: TBRTransactionStatus.CREATED },
          { where: { id: tbrTransaction.id } },
        )

        this.logger.info('Transaction record updated to CONFIRMED', {
          transactionId: tbrTransaction.id,
          context: LOGGING_CONTEXT,
        })
      } catch (error) {
        // TBR call failed - update transaction record to FAILED
        const errorMessage =
          error instanceof Error ? error.message : 'Unknown error'

        this.logger.error('TBR payment failed, marking transaction as FAILED', {
          advertId: advert.id,
          transactionId: tbrTransaction.id,
          error: errorMessage,
          context: LOGGING_CONTEXT,
        })
        try {
          await this.sequelize.transaction(async (transaction) => {
            await tbrTransaction.update(
              {
                status: TBRTransactionStatus.FAILED,
                tbrError: errorMessage,
              },
              { transaction },
            )
          })
        } catch (updateError) {
          this.logger.error(
            'Failed to update transaction record to FAILED status',
            {
              transactionId: tbrTransaction.id,
              originalError: errorMessage,
              updateError:
                updateError instanceof Error
                  ? updateError.message
                  : 'Unknown error',
              context: LOGGING_CONTEXT,
            },
          )
        }
        throw error
      }
    } catch (error) {
      this.logger.error('Failed to create TBR transaction', {
        advertId: advert.id,
        error: error instanceof Error ? error.message : 'Unknown error',
        context: LOGGING_CONTEXT,
      })
      throw error
    }
  }

  @OnEvent(LegalGazetteEvents.ADVERT_PUBLISHED_SIDE_EFFECTS)
  async sendEmailNotification({ advert, publication }: AdvertPublishedEvent) {
    const sendFromEmailAddress =
      process.env.SEND_FROM_EMAIL_ADDRESS ?? 'noreply@logbirtingablad.is'

    this.logger.info('Sending email notification for advert', {
      advertId: advert.id,
      publicationId: publication.id,
      version: publication.version,
      context: LOGGING_CONTEXT,
    })

    const emails = advert.communicationChannels?.map((ch) => ch.email)

    if (!emails || emails.length === 0) {
      this.logger.warn(
        'No emails found for advert, skipping email notification',
        {
          advertId: advert.id,
          publicationId: publication.id,
          version: publication.version,
          context: LOGGING_CONTEXT,
        },
      )
      return
    }

    const message = {
      from: `Lögbirtingablaðið <${sendFromEmailAddress}>`,
      to: emails?.join(','),
      replyTo: sendFromEmailAddress,
      subject: `Auglýsing ${advert.publicationNumber} - ${advert.type.title} ${advert.title} hefur verið útgefin`,
      text: `Auglýsing ${advert.publicationNumber} hefur verið útgefin`,
      html: `<h2>Auglýsing hefur verið útgefin:</h2><h3>${advert.publicationNumber} - ${escapeHtml(`${advert.type.title} ${advert.title}`)}</h3><p><a href="https://logbirtingablad.is/auglysingar/${advert.publicationNumber}/${publication.version}" target="_blank">Skoða auglýsingu</a></p>`,
    }

    // `sendMail` is `@LogAndHandle()`-decorated, so a failed send resolves an
    // err result rather than rejecting.
    const sent = await this.sesService.sendMail(message)
    if (!sent.result.ok) {
      this.logger.error('Failed to send email after publication', {
        error: sent.result.error,
        advertId: advert.id,
        publicationId: publication.id,
        version: publication.version,
        context: LOGGING_CONTEXT,
      })
    }
  }

  @OnEvent(LegalGazetteEvents.ADVERT_PUBLISHED_SIDE_EFFECTS)
  async generatePdf({ advert, publication, html }: AdvertPublishedEvent) {
    this.logger.info('Generating PDF for advert', {
      advertId: publication.advertId,
      publicationId: publication.id,
      version: publication.version,
      context: LOGGING_CONTEXT,
    })

    await withRetry(
      () =>
        this.pdfService.generatePdfAndSaveToS3(
          html,
          publication.advertId,
          publication.id,
          advert.title,
        ),
      {
        maxRetries: 3,
        baseDelayMs: 1000,
        maxDelayMs: 10000,
        onRetry: (attempt, error) => {
          this.logger.warn(`PDF generation retry attempt ${attempt}`, {
            error: error.message,
            advertId: publication.advertId,
            publicationId: publication.id,
            version: publication.version,
            context: LOGGING_CONTEXT,
          })
        },
      },
    ).catch((error) => {
      this.logger.error('Failed to generate PDF after publication', {
        error: error,
        advertId: publication.advertId,
        publicationId: publication.id,
        version: publication.version,
        context: LOGGING_CONTEXT,
      })
    })
  }
}
