import type { Browser } from 'puppeteer'
import { EventEmitter, TimeoutError } from 'puppeteer'

import { ServiceUnavailableException } from '@nestjs/common'

import { type Logger } from '@dmr.is/logging'

import { caseDetailedMigrate } from '../case/migrations/case-detailed.migrate'
import type { IUtilityService } from '../utility/utility.service.interface'
import { ApplicationPdfGate } from './application-pdf-gate.service'
import type { IApplicationPdfGate } from './application-pdf-gate.service.interface'
import { PdfService } from './pdf.service'
import { getBrowser } from './puppetBrowser'

jest.mock('./puppetBrowser', () => ({ getBrowser: jest.fn() }))
jest.mock('../case/migrations/case-detailed.migrate', () => ({
  caseDetailedMigrate: jest.fn(),
}))

const APPLICANT = { nationalId: '0101010000' }
const PDF = Buffer.from('pdf')
const LOST_CONNECTION = 'Protocol error (Page.printToPDF): Target closed'

type Print = () => Promise<Buffer>

/**
 * Stands in for Chromium. `print` decides how each page's PDF comes out, and
 * closing a page or the browser fails whatever that page is doing. It uses
 * puppeteer's own emitter, whose `off` does not remove a `once` listener.
 */
class FakeBrowser extends EventEmitter<{ disconnected: undefined }> {
  connected = true
  opened = 0
  readonly openPages = new Set<() => void>()

  constructor(
    private readonly print: Print,
    private readonly closeDelay = 0,
  ) {
    super()
  }

  async newPage() {
    this.opened++
    let fail!: (error: Error) => void
    const closed = new Promise<never>((_, reject) => (fail = reject))
    closed.catch(() => undefined)

    const close = () => {
      this.openPages.delete(close)
      fail(new Error(LOST_CONNECTION))
    }
    this.openPages.add(close)

    return {
      setDefaultTimeout: jest.fn(),
      setDefaultNavigationTimeout: jest.fn(),
      setUserAgent: jest.fn(),
      setJavaScriptEnabled: jest.fn(),
      setRequestInterception: jest.fn(),
      on: jest.fn(),
      setContent: jest.fn(),
      addStyleTag: jest.fn(),
      evaluate: jest.fn(),
      pdf: () => Promise.race([this.print(), closed]),
      close: async () => close(),
    }
  }

  async close() {
    this.connected = false
    setTimeout(() => {
      this.openPages.forEach((close) => close())
      this.emit('disconnected', undefined)
    }, this.closeDelay)
  }

  process() {
    return { kill: () => void this.close() }
  }
}

const never = () => new Promise<never>(() => undefined)

describe('PdfService renders', () => {
  const startBrowser = jest.mocked(getBrowser)
  const utilityService = { applicationLookup: jest.fn(), caseLookup: jest.fn() }
  let browsers: Array<FakeBrowser>
  let print: jest.Mock<Promise<Buffer>, []>

  const build = (gate?: IApplicationPdfGate) => {
    const logger = {
      debug: jest.fn(),
      info: jest.fn(),
      warn: jest.fn(),
      error: jest.fn(),
    } as unknown as Logger

    return new PdfService(
      utilityService as unknown as IUtilityService,
      gate ?? new ApplicationPdfGate(logger),
      logger,
    )
  }

  const addBrowser = (browser: FakeBrowser) => {
    browsers.push(browser)
    return browser as unknown as Browser
  }
  const openPages = () =>
    browsers.reduce((sum, browser) => sum + browser.openPages.size, 0)
  const openedPages = () =>
    browsers.reduce((sum, browser) => sum + browser.opened, 0)

  beforeEach(() => {
    jest.useFakeTimers()
    browsers = []
    print = jest.fn<Promise<Buffer>, []>().mockResolvedValue(PDF)
    startBrowser.mockImplementation(async () =>
      addBrowser(new FakeBrowser(print)),
    )
    utilityService.applicationLookup.mockResolvedValue({
      result: {
        ok: true,
        value: {
          application: {
            applicant: APPLICANT.nationalId,
            assignees: [],
            applicantActors: [],
            answers: {},
          },
        },
      },
    })
  })

  afterEach(() => {
    jest.useRealTimers()
  })

  describe('application PDFs', () => {
    it('answers with the 503 of the queue', async () => {
      const service = build({
        run: jest.fn().mockRejectedValue(new ServiceUnavailableException()),
      })

      await expect(
        service.getPdfByApplicationId('id', APPLICANT),
      ).rejects.toMatchObject({ status: 503 })
      expect(openedPages()).toBe(0)
    })

    it.each([
      ['is missing', { result: { ok: false, error: {} } }],
      [
        'belongs to somebody else',
        {
          result: {
            ok: true,
            value: {
              application: {
                applicant: '0202020000',
                assignees: [],
                applicantActors: [],
              },
            },
          },
        },
      ],
    ])('takes no place when the application %s', async (_, lookup) => {
      utilityService.applicationLookup.mockResolvedValue(lookup)
      const gate = { run: jest.fn() }

      const res = await build(gate).getPdfByApplicationId('id', APPLICANT)

      expect(res.result).toMatchObject({ ok: false, error: { code: 404 } })
      expect(gate.run).not.toHaveBeenCalled()
    })

    it('closes the page after a render', async () => {
      const res = await build().getPdfByApplicationId('id', APPLICANT)

      expect(res.unwrap()).toBe(PDF)
      expect(openedPages()).toBe(1)
      expect(openPages()).toBe(0)
    })

    it('leaves no listener on the shared browser after a render', async () => {
      const service = build()
      await service.getPdfByApplicationId('id', APPLICANT)
      await service.getPdfByApplicationId('id', APPLICANT)

      expect(browsers).toHaveLength(1)
      expect(browsers[0].listenerCount('disconnected')).toBe(0)
    })

    it('stops a render after 60 seconds and gives its place to the next one', async () => {
      print.mockImplementationOnce(never).mockImplementationOnce(never)
      const service = build()

      const stopped = [1, 2].map(() =>
        expect(
          service.getPdfByApplicationId('id', APPLICANT),
        ).rejects.toMatchObject({ status: 500 }),
      )
      const waiting = service.getPdfByApplicationId('id', APPLICANT)

      await jest.advanceTimersByTimeAsync(59_000)
      expect(openedPages()).toBe(2)
      expect(openPages()).toBe(2)

      await jest.advanceTimersByTimeAsync(1_000)
      await Promise.all(stopped)
      expect((await waiting).unwrap()).toBe(PDF)

      await jest.advanceTimersByTimeAsync(60_000)
      expect(openedPages()).toBe(3)
      expect(openPages()).toBe(0)
    })

    it('keeps the browser when a render passes its deadline', async () => {
      print.mockImplementationOnce(never)
      const service = build()
      const stopped = expect(
        service.getPdfByApplicationId('id', APPLICANT),
      ).rejects.toMatchObject({ status: 500 })

      await jest.advanceTimersByTimeAsync(60_000)
      await stopped

      expect(browsers).toHaveLength(1)
      expect(browsers[0].connected).toBe(true)
    })

    it('counts every attempt towards the same deadline', async () => {
      print
        .mockImplementationOnce(async () => {
          await new Promise((resolve) => setTimeout(resolve, 40_000))
          throw new Error(LOST_CONNECTION)
        })
        .mockImplementationOnce(never)
      const stopped = expect(
        build().getPdfByApplicationId('id', APPLICANT),
      ).rejects.toMatchObject({ status: 500 })

      await jest.advanceTimersByTimeAsync(60_000)
      await stopped

      expect(openedPages()).toBe(2)
      expect(openPages()).toBe(0)
    })

    it('tries a render that times out once', async () => {
      print.mockRejectedValue(new TimeoutError('Timed out'))
      const stopped = expect(
        build().getPdfByApplicationId('id', APPLICANT),
      ).rejects.toMatchObject({ status: 500 })

      await jest.advanceTimersByTimeAsync(60_000)
      await stopped

      expect(openedPages()).toBe(1)
    })

    it('tries again in a new browser when the connection is lost', async () => {
      print.mockRejectedValueOnce(new Error(LOST_CONNECTION))
      const render = build().getPdfByApplicationId('id', APPLICANT)

      await jest.advanceTimersByTimeAsync(5_000)

      expect((await render).unwrap()).toBe(PDF)
      expect(browsers).toHaveLength(2)
    })
  })

  describe('a Chromium that stops answering', () => {
    const stopAnswering = (method: 'newPage' | 'close') => {
      startBrowser.mockImplementationOnce(async () => {
        const browser = new FakeBrowser(print)
        if (method === 'newPage') {
          browser.newPage = never
        } else {
          const newPage = browser.newPage.bind(browser)
          browser.newPage = async () => ({ ...(await newPage()), close: never })
        }
        return addBrowser(browser)
      })
    }

    it.each(['newPage', 'close'] as const)(
      'is ended after the deadline when %s hangs, and the next render gets a new one',
      async (method) => {
        stopAnswering(method)
        print.mockImplementationOnce(
          method === 'close' ? never : async () => PDF,
        )
        const service = build()
        const stopped = expect(
          service.getPdfByApplicationId('id', APPLICANT),
        ).rejects.toMatchObject({ status: 500 })

        await jest.advanceTimersByTimeAsync(65_001)
        await stopped
        expect(browsers[0].connected).toBe(false)

        const next = await service.getPdfByApplicationId('id', APPLICANT)
        expect(next.unwrap()).toBe(PDF)
        expect(browsers).toHaveLength(2)
      },
    )

    it('gives the place back at the deadline when it does not start', async () => {
      startBrowser.mockImplementation(never)
      const stopped = expect(
        build().getPdfByApplicationId('id', APPLICANT),
      ).rejects.toMatchObject({ status: 500 })

      await jest.advanceTimersByTimeAsync(60_000)
      await stopped
    })

    it('does not hold a finished PDF when the connection drops while the page closes', async () => {
      stopAnswering('close')
      const service = build()
      const render = service.getPdfByApplicationId('id', APPLICANT)
      const issue = service.generateIssuePdf('', '', [])
      await jest.advanceTimersByTimeAsync(0)

      await browsers[0].close()
      await jest.advanceTimersByTimeAsync(0)

      expect((await render).unwrap()).toBe(PDF)
      await expect(issue).resolves.toBe(PDF)
    })

    it('is tried again when the connection drops while a page opens', async () => {
      stopAnswering('newPage')
      const render = build().getPdfByApplicationId('id', APPLICANT)
      await jest.advanceTimersByTimeAsync(0)

      await browsers[0].close()
      await jest.advanceTimersByTimeAsync(5_000)

      expect((await render).unwrap()).toBe(PDF)
    })
  })

  describe('the shared browser', () => {
    it('starts once for two renders that begin together', async () => {
      const service = build()

      await Promise.all([
        service.getPdfByApplicationId('a', APPLICANT),
        service.getPdfByApplicationId('b', APPLICANT),
      ])

      expect(browsers).toHaveLength(1)
      expect(openedPages()).toBe(2)
    })

    it('starts again after a failed start', async () => {
      startBrowser.mockRejectedValueOnce(new Error('Failed to launch'))
      const render = build().getPdfByApplicationId('id', APPLICANT)

      await jest.advanceTimersByTimeAsync(5_000)

      expect((await render).unwrap()).toBe(PDF)
    })

    it.each([
      ['at once', 0],
      ['when the first one has a new browser', 6_000],
    ])(
      'finishes both renders when one loses the connection and the other notices %s',
      async (_, closeDelay) => {
        startBrowser.mockImplementationOnce(async () =>
          addBrowser(new FakeBrowser(print, closeDelay)),
        )
        print
          .mockRejectedValueOnce(new Error(LOST_CONNECTION))
          .mockImplementationOnce(never)
          .mockImplementation(async () => {
            await new Promise((resolve) => setTimeout(resolve, 3_000))
            return PDF
          })
        const service = build()
        const renders = Promise.all([
          service.getPdfByApplicationId('a', APPLICANT),
          service.getPdfByApplicationId('b', APPLICANT),
        ])

        await jest.advanceTimersByTimeAsync(20_000)

        const results = await renders
        expect(results.map((res) => res.unwrap())).toEqual([PDF, PDF])
        expect(browsers).toHaveLength(2)
        expect(openedPages()).toBe(4)
        expect(openPages()).toBe(0)
      },
    )

    it('is closed when the app stops while it is starting', async () => {
      const browser = new FakeBrowser(never)
      startBrowser.mockImplementationOnce(async () => {
        await new Promise((resolve) => setTimeout(resolve, 1_000))
        return browser as unknown as Browser
      })
      const service = build()
      service.getPdfByApplicationId('id', APPLICANT).catch(() => undefined)
      await jest.advanceTimersByTimeAsync(0)

      const stopped = service.onModuleDestroy()
      await jest.advanceTimersByTimeAsync(1_000)
      await stopped

      expect(browser.connected).toBe(false)
    })
  })

  describe.each([
    ['issue', (service: PdfService) => service.generateIssuePdf('', '', [])],
    [
      'case',
      async (service: PdfService) =>
        (await service.generatePdfByCaseId('id')).unwrap(),
    ],
  ])('%s PDFs', (_, render) => {
    beforeEach(() => {
      utilityService.caseLookup.mockResolvedValue({ unwrap: () => ({}) })
      jest.mocked(caseDetailedMigrate).mockReturnValue({
        advertTitle: 'Titill',
        advertType: { title: 'Reglugerð' },
        advertDepartment: { title: 'B deild' },
        html: '<p>Texti</p>',
        additions: [],
        signature: { html: '', records: [] },
      } as unknown as ReturnType<typeof caseDetailedMigrate>)
    })

    it('render on their own', async () => {
      const gate = { run: jest.fn() }

      await expect(render(build(gate))).resolves.toBe(PDF)
      expect(gate.run).not.toHaveBeenCalled()
    })

    it('are ready on the third attempt', async () => {
      print
        .mockRejectedValueOnce(new TimeoutError('Timed out'))
        .mockRejectedValueOnce(new Error(LOST_CONNECTION))
      const pdf = render(build())

      await jest.advanceTimersByTimeAsync(10_000)

      await expect(pdf).resolves.toBe(PDF)
      expect(openedPages()).toBe(3)
    })

    it('finish a render of 90 seconds', async () => {
      print.mockImplementationOnce(async () => {
        await new Promise((resolve) => setTimeout(resolve, 90_000))
        return PDF
      })
      const pdf = render(build())

      await jest.advanceTimersByTimeAsync(90_000)

      await expect(pdf).resolves.toBe(PDF)
    })
  })
})
