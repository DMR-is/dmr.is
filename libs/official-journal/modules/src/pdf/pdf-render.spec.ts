import type { Browser } from 'puppeteer'
import { TimeoutError } from 'puppeteer'

import { ServiceUnavailableException } from '@nestjs/common'

import { type Logger } from '@dmr.is/logging'

import { IUtilityService } from '../utility/utility.service.interface'
import { ApplicationPdfGate } from './application-pdf-gate.service'
import { IApplicationPdfGate } from './application-pdf-gate.service.interface'
import { PdfService } from './pdf.service'
import { getBrowser } from './puppetBrowser'

jest.mock('./puppetBrowser', () => ({ getBrowser: jest.fn() }))

const APPLICANT = { nationalId: '0101010000' }
const PDF = Buffer.from('pdf')
const LOST_CONNECTION = 'Protocol error (Page.printToPDF): Target closed'

type Print = () => Promise<Buffer>

/**
 * Stands in for Chromium. `print` decides how each page's PDF comes out, and
 * closing a page or the browser fails whatever that page is doing.
 */
class FakeBrowser {
  connected = true
  opened = 0
  readonly openPages = new Set<() => void>()

  constructor(
    private readonly print: Print,
    private readonly closeDelay = 0,
  ) {}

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
    setTimeout(
      () => this.openPages.forEach((close) => close()),
      this.closeDelay,
    )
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

  describe('issue PDFs', () => {
    it('render while every place for application PDFs is taken', async () => {
      print.mockImplementationOnce(never).mockImplementationOnce(never)
      const service = build()
      const stopped = [1, 2, 3].map(() =>
        service.getPdfByApplicationId('id', APPLICANT).catch(() => undefined),
      )
      await jest.advanceTimersByTimeAsync(0)
      expect(openPages()).toBe(2)

      await expect(service.generateIssuePdf('', '', [])).resolves.toBe(PDF)

      await jest.advanceTimersByTimeAsync(60_000)
      await Promise.all(stopped)
    })

    it('get three attempts, also after a timeout', async () => {
      print
        .mockRejectedValueOnce(new TimeoutError('Timed out'))
        .mockRejectedValueOnce(new TimeoutError('Timed out'))
      const issue = build().generateIssuePdf('', '', [])

      await jest.advanceTimersByTimeAsync(10_000)

      await expect(issue).resolves.toBe(PDF)
      expect(openedPages()).toBe(3)
    })

    it('have no deadline for the whole render', async () => {
      print.mockImplementationOnce(async () => {
        await new Promise((resolve) => setTimeout(resolve, 90_000))
        return PDF
      })
      const issue = build().generateIssuePdf('', '', [])

      await jest.advanceTimersByTimeAsync(90_000)

      await expect(issue).resolves.toBe(PDF)
    })
  })
})
