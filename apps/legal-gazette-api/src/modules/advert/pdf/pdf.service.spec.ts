import { getModelToken } from '@nestjs/sequelize'
import { Test } from '@nestjs/testing'

import { LOGGER_PROVIDER } from '@dmr.is/logging'
import { IAWSService } from '@dmr.is/shared-modules'
import { ResultWrapper } from '@dmr.is/types'

import { AdvertPublicationModel } from '#src/models/advert-publication.model'

import { getBrowser } from './lib/browser'
import { PdfService } from './pdf.service'
import { PdfDownloadGate } from './pdf-download-gate.service'
import { IPdfDownloadGate } from './pdf-download-gate.service.interface'

jest.mock('./lib/browser', () => ({ getBrowser: jest.fn() }))

describe('PdfService', () => {
  const setContent = jest.fn()
  const setJavaScriptEnabled = jest.fn()
  const setRequestInterception = jest.fn()
  const on = jest.fn()
  let service: PdfService

  beforeEach(async () => {
    jest.mocked(getBrowser).mockResolvedValue({
      close: jest.fn(),
      newPage: jest.fn().mockResolvedValue({
        addStyleTag: jest.fn(),
        pdf: jest.fn().mockResolvedValue(Buffer.from('pdf')),
        setContent,
        setJavaScriptEnabled,
        setRequestInterception,
        on,
      }),
    } as unknown as Awaited<ReturnType<typeof getBrowser>>)

    const module = await Test.createTestingModule({
      providers: [
        PdfService,
        { provide: IPdfDownloadGate, useClass: PdfDownloadGate },
        {
          provide: LOGGER_PROVIDER,
          useValue: { debug: jest.fn(), warn: jest.fn() },
        },
        {
          provide: IAWSService,
          useValue: {
            uploadObject: jest.fn().mockResolvedValue(ResultWrapper.ok('')),
          },
        },
        {
          provide: getModelToken(AdvertPublicationModel),
          useValue: {
            findOneOrThrow: jest.fn().mockResolvedValue({ update: jest.fn() }),
          },
        },
      ],
    }).compile()

    service = module.get(PdfService)
  })

  it('uses the advert title as typed for the document title', async () => {
    await service.generatePdfAndSaveToS3(
      '<p>Efni</p>',
      'advert-123',
      'publication-123',
      'Jón & "Vör" < 5',
    )

    expect(setContent).toHaveBeenCalledWith(
      '<head><title>Jón &amp; &quot;Vör&quot; &lt; 5</title></head><p>Efni</p>',
      expect.anything(),
    )
  })

  it('renders without scripts and external resources', async () => {
    await service.generatePdfFromHtml('<p>Efni</p>')

    expect(setJavaScriptEnabled).toHaveBeenCalledWith(false)
    expect(setRequestInterception).toHaveBeenCalledWith(true)
    const [event, onRequest] = on.mock.calls[0]
    expect(event).toBe('request')

    const request = (url: string) => ({
      url: () => url,
      resourceType: () => 'image',
      continue: jest.fn(),
      abort: jest.fn(),
    })
    const inline = request('data:image/png;base64,AA==')
    const external = request('https://example.is/mynd.png')
    onRequest(inline)
    onRequest(external)

    expect(inline.continue).toHaveBeenCalled()
    expect(external.abort).toHaveBeenCalled()
  })

  it('applies the page settings before it loads the content', async () => {
    await service.generatePdfFromHtml('<p>Efni</p>')

    const [loaded] = setContent.mock.invocationCallOrder
    for (const setting of [setJavaScriptEnabled, setRequestInterception, on]) {
      expect(setting.mock.invocationCallOrder[0]).toBeLessThan(loaded)
    }
  })

  it('shares one render between downloads of the same publication', async () => {
    const download = () =>
      service.handleAdvertPdf('advert-123', 'publication-123', '<p>Efni</p>')

    await Promise.all([download(), download()])

    expect(getBrowser).toHaveBeenCalledTimes(1)
  })
})
