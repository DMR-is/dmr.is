import { type Page } from 'puppeteer'

import { Inject, Injectable } from '@nestjs/common'
import { InjectModel } from '@nestjs/sequelize'

import { type Logger, LOGGER_PROVIDER } from '@dmr.is/logging'
import { IAWSService } from '@dmr.is/shared-modules'

import { AdvertPublicationModel } from '#src/models/advert-publication.model'

import { getBrowser } from './lib/browser'
import {
  firstPageHeader,
  issueOverwriteCss,
  lastPageFooter,
  pageHeaders,
  pdfMetaTitle,
} from './lib/issue-templates'
import { mergePdfBuffers, PdfBufferInformation } from './lib/mergeBuffer'
import { pdfStyles } from './lib/pdf.css'
import { IPdfDownloadGate } from './pdf-download-gate.service.interface'

const LOGGING_CONTEXT = 'PdfService'

/**
 * Longer than Puppeteer's own timeouts for an issue put together: 30 seconds for
 * the content, and 30 for fonts and 30 for printing in each of the two prints.
 */
const RENDER_DEADLINE_MS = 3 * 60 * 1000

const bucket =
  process.env.LEGAL_GAZETTE_BUCKET || 'legal-gazette-files-bucket-dev'
const cdnUrl =
  process.env.LEGAL_GAZETTE_CDN_URL ||
  'https://files.legal-gazette.dev.dmr-dev.cloud'

@Injectable()
export class PdfService {
  constructor(
    @Inject(LOGGER_PROVIDER) private readonly logger: Logger,
    @Inject(IAWSService) private readonly s3: IAWSService,
    @InjectModel(AdvertPublicationModel)
    private readonly advertPublicationModel: typeof AdvertPublicationModel,
    @Inject(IPdfDownloadGate) private readonly downloadGate: IPdfDownloadGate,
  ) {}

  async generatePdfFromHtml(
    html: string,
    logMeta: Record<string, unknown> = {},
  ): Promise<Buffer> {
    return this.renderPage(
      html,
      [pdfStyles],
      (page) => page.pdf({ format: 'A4' }),
      logMeta,
    )
  }

  /**
   * The page runs without scripts and network. The fonts are data URIs in the
   * styles and our own images are inline, so only an external image in the
   * advert itself is left out.
   */
  private async renderPage<T>(
    html: string,
    styles: string[],
    print: (page: Page) => Promise<T>,
    logMeta: Record<string, unknown>,
  ): Promise<T> {
    const browser = await getBrowser()
    // Not every step has a timeout of its own. Ending the process fails them all
    const deadline = setTimeout(() => {
      browser.process()?.kill('SIGKILL')
    }, RENDER_DEADLINE_MS)
    try {
      const page = await browser.newPage()

      await page.setJavaScriptEnabled(false)
      await page.setRequestInterception(true)
      page.on('request', (request) => {
        const url = request.url()
        // `about:` is the blank document that `setContent` writes into
        if (url.startsWith('data:') || url.startsWith('about:')) {
          request.continue()
          return
        }
        this.logger.warn('Skipped an external resource in a PDF', {
          context: LOGGING_CONTEXT,
          ...logMeta,
          resourceType: request.resourceType(),
        })
        request.abort()
      })

      await page.setContent(html, { waitUntil: 'load' })
      for (const content of styles) {
        await page.addStyleTag({ content })
      }

      return await print(page)
    } catch (error) {
      this.logger.warn('Failed to generate PDF', {
        context: LOGGING_CONTEXT,
        ...logMeta,
        error: error,
      })

      throw error
    } finally {
      await browser.close()
      clearTimeout(deadline)
    }
  }

  async uploadPdfToS3(
    key: string,
    fileName: string,
    pdfBuffer: Buffer,
    hash?: string,
  ) {
    const upload = await this.s3.uploadObject(
      bucket,
      key,
      fileName,
      pdfBuffer,
      hash,
    )

    if (upload.result.ok === false) {
      this.logger.warn('Failed to upload pdf to s3', {
        error: upload.result.error,
        context: LOGGING_CONTEXT,
        key: key,
        upload: upload,
      })
      throw new Error('Failed to upload pdf to s3')
    } else {
      this.logger.debug('PDF generated and saved to S3', {
        context: LOGGING_CONTEXT,
        key: key,
        upload: upload,
      })
    }

    const url = `${cdnUrl}/${key}`
    return { s3Url: url }
  }
  async generatePdfAndSaveToS3(
    html: string,
    advertId: string,
    publicationId: string,
    title?: string,
  ): Promise<{ s3Url: string; key: string; pdfBuffer: Buffer }> {
    const pdfBuffer = await this.generatePdfFromHtml(
      `${title ? pdfMetaTitle(title) : ''}${html}`,
      { advertId, publicationId },
    )

    const fileName = 'advert.pdf'
    const key = `adverts/${advertId}/${publicationId}/${fileName}`
    const uploadRes = await this.uploadPdfToS3(key, fileName, pdfBuffer)

    const publication = await this.advertPublicationModel.findOneOrThrow({
      where: { id: publicationId, advertId },
    })

    const url = uploadRes.s3Url

    await publication.update({
      pdfUrl: url,
    })

    return {
      s3Url: url,
      key: key,
      pdfBuffer,
    }
  }

  async getPdfFromS3(s3Url: string): Promise<Buffer> {
    const url = new URL(s3Url)
    const key = url.pathname.slice(1)

    const download = await this.s3.getObjectBuffer(key, bucket)

    if (download.result.ok === false) {
      this.logger.warn('Failed to download pdf from s3', {
        error: download.result.error,
        context: LOGGING_CONTEXT,
        key: key,
        s3Url,
      })
      throw new Error('Failed to download pdf from s3')
    } else {
      this.logger.debug('Fetching PDF from S3', {
        context: LOGGING_CONTEXT,
        s3Url,
      })
    }

    return download.result.value
  }

  async handleAdvertPdf(
    advertId: string,
    publicationId: string,
    html: string,
    pdfUrl?: string,
    title?: string,
  ): Promise<Buffer> {
    if (pdfUrl) {
      return this.getPdfFromS3(pdfUrl)
    }
    const pdfBuffer = await this.downloadGate.run(publicationId, async () => {
      const generated = await this.generatePdfAndSaveToS3(
        html,
        advertId,
        publicationId,
        title,
      )
      return generated.pdfBuffer
    })

    this.logger.debug('Fetching advert PDF', {
      context: LOGGING_CONTEXT,
      advertId: advertId,
    })

    return pdfBuffer
  }

  async generatePdfIssueFromHtml(
    htmlContent: string,
    constants: {
      issueNr: number
      issueYear: number
      yearsIssued: number
      pageNumberDisplayStart: number
      fullDate: string
      syslumadur: string
    },
  ): Promise<PdfBufferInformation> {
    const issueFormatted = `${constants.issueNr}/${constants.issueYear}`
    const html =
      firstPageHeader(
        constants.issueNr,
        constants.yearsIssued,
        constants.fullDate,
      ) +
      htmlContent +
      lastPageFooter(
        constants.syslumadur,
        constants.issueNr,
        constants.issueYear,
      )

    const pages = await this.renderPage(
      html,
      [pdfStyles, issueOverwriteCss],
      async (page) => [
        await page.pdf({ format: 'A4', pageRanges: '1' }),
        await page.pdf({
          format: 'A4',
          pageRanges: '2-',
          footerTemplate: '<div></div>',
          headerTemplate: pageHeaders(issueFormatted),
          displayHeaderFooter: true,
        }),
      ],
      { issue: issueFormatted },
    )

    return mergePdfBuffers(pages, constants.pageNumberDisplayStart)
  }
}
