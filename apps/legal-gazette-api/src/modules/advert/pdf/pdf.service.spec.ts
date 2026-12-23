import { getModelToken } from '@nestjs/sequelize'
import { Test } from '@nestjs/testing'

import { LOGGER_PROVIDER } from '@dmr.is/logging'
import { IAWSService } from '@dmr.is/shared-modules'
import { ResultWrapper } from '@dmr.is/types'

import { AdvertPublicationModel } from '#src/models/advert-publication.model'

import { getBrowser } from './lib/browser'
import { PdfService } from './pdf.service'

jest.mock('./lib/browser', () => ({ getBrowser: jest.fn() }))

describe('PdfService', () => {
  const setContent = jest.fn()
  let service: PdfService

  beforeEach(async () => {
    jest.mocked(getBrowser).mockResolvedValue({
      close: jest.fn(),
      newPage: jest.fn().mockResolvedValue({
        addStyleTag: jest.fn(),
        pdf: jest.fn().mockResolvedValue(Buffer.from('pdf')),
        setContent,
      }),
    } as unknown as Awaited<ReturnType<typeof getBrowser>>)

    const module = await Test.createTestingModule({
      providers: [
        PdfService,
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
      'Jón & "Vör" <ehf.>',
    )

    expect(setContent).toHaveBeenCalledWith(
      '<head><title>Jón &amp; &quot;Vör&quot; &lt;ehf.&gt;</title></head><p>Efni</p>',
      expect.anything(),
    )
  })
})
