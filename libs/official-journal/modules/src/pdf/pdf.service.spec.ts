import { Test } from '@nestjs/testing'

import { LOGGER_PROVIDER, LoggingModule } from '@dmr.is/logging'
import { IAWSService } from '@dmr.is/shared-modules'
import { ResultWrapper } from '@dmr.is/types'

import { IUtilityService } from '../utility/utility.service.interface'
import { IApplicationPdfGate } from './application-pdf-gate.service.interface'
import { PdfService } from './pdf.service'
import { IPdfService } from './pdf.service.interface'

const passThroughGate: IApplicationPdfGate = { run: (render) => render() }

describe('PdfService', () => {
  let service: IPdfService
  beforeAll(async () => {
    const app = await Test.createTestingModule({
      imports: [LoggingModule],
      providers: [
        {
          provide: IPdfService,
          useClass: PdfService,
        },
        {
          provide: LOGGER_PROVIDER,
          useValue: {
            info: jest.fn(),
            warn: jest.fn(),
            error: jest.fn(),
          },
        },
        {
          provide: IUtilityService,
          useValue: () => ({}),
        },
        {
          provide: IApplicationPdfGate,
          useValue: passThroughGate,
        },
        {
          provide: IAWSService,
          useValue: () => ({}),
        },
      ],
    }).compile()
    service = app.get<IPdfService>(IPdfService)
  })
  describe('Should exists', () => {
    it('should be defined', () => {
      expect(service).toBeDefined()
    })
  })
})

describe('PdfService.getPdfByApplicationId access', () => {
  const build = (applicationLookup: jest.Mock) =>
    new PdfService({ applicationLookup } as never, passThroughGate, {
      info: jest.fn(),
      warn: jest.fn(),
      error: jest.fn(),
    } as never)

  it('returns 404 for a caller who is not a party', async () => {
    const service = build(
      jest.fn().mockResolvedValue({
        result: {
          ok: true,
          value: {
            application: {
              applicant: '0101010000',
              assignees: [],
              applicantActors: [],
            },
          },
        },
      }),
    )
    const res = await service.getPdfByApplicationId('id', {
      nationalId: '0505050000',
    })
    expect(res.result.ok).toBe(false)
    expect((res.result as { error: { code: number } }).error.code).toBe(404)
  })

  it('returns 404 when the application cannot be fetched', async () => {
    const service = build(
      jest.fn().mockResolvedValue({ result: { ok: false, error: {} } }),
    )
    const res = await service.getPdfByApplicationId('id', {
      nationalId: '0101010000',
    })
    expect((res.result as { error: { code: number } }).error.code).toBe(404)
  })
})

describe('PdfService.getPdfByApplicationId drafts', () => {
  const renderDraft = async (answers: unknown) => {
    const service = new PdfService(
      {
        applicationLookup: jest.fn().mockResolvedValue({
          result: {
            ok: true,
            value: {
              application: {
                applicant: '0101010000',
                assignees: [],
                applicantActors: [],
                answers,
              },
            },
          },
        }),
      } as never,
      passThroughGate,
      { info: jest.fn(), warn: jest.fn(), error: jest.fn() } as never,
    )
    const generatePdf = jest
      .spyOn(service as any, 'generatePdfFromHtml')
      .mockResolvedValue(ResultWrapper.ok(Buffer.from('pdf')))

    const res = await service.getPdfByApplicationId('id', {
      nationalId: '0101010000',
    })
    expect(res.result.ok).toBe(true)

    return generatePdf.mock.calls[0][0] as string
  }

  it('leaves the type line empty when no type is chosen', async () => {
    const html = await renderDraft({
      advert: { type: null, title: 'Titill', html: '<p>Texti</p>' },
    })

    expect(html).toContain('<div class="regulation__prefix"></div>')
    expect(html).toContain('<h1 class="regulation__title">Titill</h1>')
    expect(html).toContain('<p>Texti</p>')
  })

  it('shows the type when one is chosen', async () => {
    const html = await renderDraft({
      advert: {
        type: { title: 'Reglugerð' },
        title: 'Titill',
        html: '<p>Texti</p>',
      },
    })

    expect(html).toContain('<div class="regulation__prefix">REGLUGERÐ</div>')
  })

  it.each([
    [
      'empty advert fields',
      { advert: { type: null, title: null, html: null } },
    ],
    ['no advert answers', {}],
  ])('renders a draft with %s', async (_, answers) => {
    const html = await renderDraft(answers)

    expect(html).toContain('<h1 class="regulation__title"></h1>')
    expect(html).not.toMatch(/undefined|null/)
  })
})
