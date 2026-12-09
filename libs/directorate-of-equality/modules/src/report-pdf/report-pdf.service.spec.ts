import { PDFDocument } from 'pdf-lib'

import { BadRequestException } from '@nestjs/common'

import { Paging } from '@dmr.is/shared-dto'

import { getBrowser } from '../pdf-render/lib/browser'
import { PdfRenderService } from '../pdf-render/pdf-render.service'
import { GetReportOutlierGroupsResponseDto } from '../report/dto/get-report-outlier-groups-response.dto'
import { computeSalaryAnalysisCore } from '../report/lib/salary-analysis-core'
import {
  PayStatusEnum,
  type WageGapEmployeeInput,
} from '../report/lib/wage-gap-decomposition'
import {
  EqualityContentTypeEnum,
  GenderEnum,
  ReportTypeEnum,
} from '../report/models/report.enums'
import { GetReportOutliersResponseDto } from '../report-employee/dto/get-report-outliers-response.dto'
import { ReportEmployeeOutlierDto } from '../report-employee/dto/report-employee-outlier.dto'
import { ReportOutlierGroupDto } from '../report-employee/dto/report-outlier-group.dto'
import { BenefitsBreakdownDto } from '../report-statistics/dto/benefits-breakdown.dto'
import { SalaryByGenderAndScoreDto } from '../report-statistics/dto/salary-by-gender-and-score.dto'
import { computePayDispersion } from '../report-statistics/lib/pay-dispersion'
import { computePayDispersionWithoutNeutral } from '../report-statistics/lib/pay-dispersion-without-neutral'
import { formatHourlyRate } from './lib/format'
import { ReportPdfService } from './report-pdf.service'

jest.mock('../pdf-render/lib/browser', () => ({ getBrowser: jest.fn() }))

const pdfMock = jest.fn(async () => new Uint8Array([1, 2, 3]))
const closeMock = jest.fn(async () => undefined)

/** Captures the `setContent` calls so the wait strategy can be asserted. */
const setContentMock = jest.fn(async () => undefined)

const setJavaScriptEnabledMock = jest.fn(async () => undefined)
const setRequestInterceptionMock = jest.fn(async () => undefined)

/**
 * The `request` handler the service registers, captured so the tests can drive
 * it with URLs directly. Puppeteer would otherwise only invoke it against a
 * real page, which these tests deliberately do not have.
 */
let requestHandler: ((request: FakeRequest) => void) | null = null

type FakeRequest = {
  url: () => string
  continue: jest.Mock
  abort: jest.Mock
}

function makeRequest(url: string): FakeRequest {
  return { url: () => url, continue: jest.fn(), abort: jest.fn() }
}

function mockBrowser() {
  requestHandler = null
  ;(getBrowser as jest.Mock).mockResolvedValue({
    newPage: async () => ({
      setContent: setContentMock,
      setJavaScriptEnabled: setJavaScriptEnabledMock,
      setRequestInterception: setRequestInterceptionMock,
      on: (event: string, handler: (request: FakeRequest) => void) => {
        if (event === 'request') requestHandler = handler
      },
      addStyleTag: jest.fn(async () => undefined),
      pdf: pdfMock,
    }),
    close: closeMock,
  })
}

const salaryReport = {
  id: 'r1',
  type: ReportTypeEnum.SALARY,
  company: { name: 'Test ehf.', nationalId: '111111-1111' },
  subsidiaries: [],
  equalityReport: { content: '<p>efni</p>' },
}

const statistics: SalaryByGenderAndScoreDto = {
  dataPoints: [],
  regressionLine: { slope: 0, intercept: 0, rSquared: 1 },
  scoreBuckets: [],
  totals: {
    maleAverageSalary: 0,
    femaleAverageSalary: 0,
    overallAverageSalary: 0,
    maleMedianSalary: 0,
    femaleMedianSalary: 0,
    overallMedianSalary: 0,
    wageGapPercent: null,
    maleCount: 0,
    femaleCount: 0,
    neutralAverageSalary: null,
    neutralMedianSalary: null,
    neutralCount: 0,
  },
}

function makePaging(overrides: Partial<Paging> = {}): Paging {
  return {
    page: 1,
    pageSize: 200,
    totalPages: 1,
    totalItems: 0,
    nextPage: null,
    previousPage: null,
    hasNextPage: false,
    hasPreviousPage: false,
    ...overrides,
  }
}

function makeOutlier(
  overrides: Partial<ReportEmployeeOutlierDto> = {},
): ReportEmployeeOutlierDto {
  return {
    id: 'outlier-1',
    reportEmployeeId: 'employee-1',
    employeeOrdinal: 1,
    gender: GenderEnum.FEMALE,
    roleTitle: 'Sérfræðingur',
    score: 500,
    groupId: 'group-1',
    groupName: 'Sérfræðingar',
    reason: 'Skýring á mismun',
    action: 'Úrbót fyrirhuguð',
    signatureName: 'Jón J. Jónsson',
    signatureRole: 'Framkvæmdastjóri',
    regularHourlyWage: 4750,
    expectedHourlyWage: 5000,
    deviationPercent: -5,
    payStatus: 'UNDERPAID',
    contributionShare: 42.5,
    remedyDate: '2027-03-01',
    ...overrides,
  }
}

/**
 * A complete `ReportOutlierGroupDto`. `reportId` defaults to `'r1'`, the id
 * every test in this file generates for — a group carrying a different report's
 * id is not a shape `getOutlierGroups(reportId)` can return.
 */
function makeGroup(
  overrides: Partial<ReportOutlierGroupDto> = {},
): ReportOutlierGroupDto {
  return {
    id: 'g1',
    reportId: 'r1',
    name: 'Hópur A',
    reason: 'Skýring á mismun',
    action: 'Úrbót fyrirhuguð',
    signatureName: 'Jón J. Jónsson',
    signatureRole: 'Framkvæmdastjóri',
    remedyDate: '2027-03-01',
    ...overrides,
  }
}

/** A real, loadable PDF with `pages` blank pages. */
async function makePdf(pages: number): Promise<Buffer> {
  const doc = await PDFDocument.create()
  for (let i = 0; i < pages; i++) doc.addPage()
  return Buffer.from(await doc.save())
}

async function pageCount(pdf: Buffer): Promise<number> {
  return (await PDFDocument.load(pdf)).getPageCount()
}

function makeService(reportOverrides = {}) {
  const logger = { debug: jest.fn(), warn: jest.fn() }
  const reportService = {
    getById: jest.fn(async () => ({ ...salaryReport, ...reportOverrides })),
    getOutliers: jest.fn(
      async (): Promise<GetReportOutliersResponseDto> => ({
        outliers: [],
        paging: makePaging(),
      }),
    ),
    // Annotated, like `getOutliers` above: without a return type the empty
    // default infers `groups: never[]`, and every `mockResolvedValue` in this
    // file is then checked against `never` instead of `ReportOutlierGroupDto`.
    getOutlierGroups: jest.fn(
      async (): Promise<GetReportOutlierGroupsResponseDto> => ({ groups: [] }),
    ),
    getEqualityContentPdf: jest.fn(async () => ({
      pdf: Buffer.alloc(0),
      fileName: 'aaetlun.pdf',
    })),
  }
  const statisticsService = {
    getRegularHourlyWageByScoreAll: jest.fn(async () => statistics),
    // Monthly krónur, fetched separately from the rate statistics — see the
    // note on `payComponents` in the salary template.
    // Annotated for the same reason as `getOutlierGroups`: inferred, this mock
    // silently returned a `GenderBenefitsDto` without any of the three
    // `median*` fields — a shape the statistics service cannot produce.
    getBenefitsBreakdown: jest.fn(
      async (): Promise<BenefitsBreakdownDto> => ({
        male: {
          averageAdditionalSalary: 0,
          averageBonusSalary: 0,
          averageTotal: 0,
          medianAdditionalSalary: 0,
          medianBonusSalary: 0,
          medianTotal: 0,
          count: 0,
        },
        female: {
          averageAdditionalSalary: 0,
          averageBonusSalary: 0,
          averageTotal: 0,
          medianAdditionalSalary: 0,
          medianBonusSalary: 0,
          medianTotal: 0,
          count: 0,
        },
        overall: {
          averageAdditionalSalary: 0,
          averageBonusSalary: 0,
          averageTotal: 0,
          medianAdditionalSalary: 0,
          medianBonusSalary: 0,
          medianTotal: 0,
          count: 0,
        },
        additionalWageGapPercent: null,
        neutral: null,
        overallWithoutNeutral: null,
        bonusWageGapPercent: null,
        totalWageGapPercent: null,
      }),
    ),
  }

  const service = new ReportPdfService(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    logger as any,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    reportService as any,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    statisticsService as any,
    // The real renderer over the mocked browser, so the hardening and wait
    // assertions below still cover what a report render actually does.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    new PdfRenderService(logger as any),
  )

  return { service, reportService, statisticsService }
}

describe('ReportPdfService', () => {
  beforeEach(() => {
    jest.clearAllMocks()
    mockBrowser()
  })

  describe('generateReportPdf', () => {
    it('renders a salary report, fetching statistics and outliers', async () => {
      const { service, reportService, statisticsService } = makeService()

      const result = await service.generateReportPdf('r1')

      expect(Buffer.isBuffer(result.pdf)).toBe(true)
      expect(result.fileName).toBe('launagreining-r1.pdf')
      expect(reportService.getById).toHaveBeenCalledWith('r1')
      expect(
        statisticsService.getRegularHourlyWageByScoreAll,
      ).toHaveBeenCalledWith('r1', {
        excludeNeutral: true,
      })
      expect(reportService.getOutliers).toHaveBeenCalled()
      expect(closeMock).toHaveBeenCalled()
    })

    /**
     * The one salary PDF is the document a company may publish, so on a v5
     * report every live figure is computed as if kynsegin did not exist.
     */
    it('computes a v5 report without kynsegin', async () => {
      const { service, statisticsService } = makeService({
        result: {
          calculationVersion: 'v5',
          neutralComparison: { available: true },
          wageGapDecomposition: {
            oskyrtAvailable: false,
            pooledFit: null,
            employees: [],
            oskyrtWithinBenchmark: null,
          },
          chartPoints: [],
        },
      })

      const result = await service.generateReportPdf('r1')

      expect(result.fileName).toBe('launagreining-r1.pdf')
      expect(
        statisticsService.getRegularHourlyWageByScoreAll,
      ).toHaveBeenCalledWith('r1', { excludeNeutral: true })
      expect(statisticsService.getBenefitsBreakdown).toHaveBeenCalledWith(
        'r1',
        { excludeNeutral: true },
      )
    })

    // No backfill: a pre-v5 report counted kynsegin as women in its frozen
    // gap, and its PDF keeps doing so.
    it('keeps a pre-v5 report as it was filed', async () => {
      const { service, statisticsService } = makeService({
        result: {
          calculationVersion: 'v4',
          neutralComparison: null,
          wageGapDecomposition: { oskyrtAvailable: false, employees: [] },
          payDispersion: null,
        },
      })

      await service.generateReportPdf('r1')

      expect(
        statisticsService.getRegularHourlyWageByScoreAll,
      ).toHaveBeenCalledWith('r1', { excludeNeutral: false })
    })

    it('labels a kynsegin ábending as Kona on a pre-v5 report, as it was counted', async () => {
      const row = {
        employeeOrdinal: 7,
        gender: GenderEnum.NEUTRAL,
        score: 300,
        regularHourlyWage: 2500,
        expectedHourlyWage: 4000,
        deviationPercent: -37.5,
        payStatus: PayStatusEnum.UNDERPAID,
        studentizedResidual: -2.4,
      }
      const { service } = makeService({
        result: {
          calculationVersion: 'v4',
          neutralComparison: null,
          wageGapDecomposition: { oskyrtAvailable: false, employees: [] },
          payDispersion: {
            available: true,
            blockers: [],
            population: 'ALL_EMPLOYEES',
            threshold: 2,
            cohortResidualSpreadPercentUp: 10,
            cohortResidualSpreadPercentDown: 10,
            employees: [row],
            countBelowExpected: 1,
            countAboveExpected: 0,
            chanceCriticalSpreads: null,
          },
        },
      })

      await service.generateReportPdf('r1')

      const html = (setContentMock.mock.calls as unknown as [string][])[0][0]
      expect(html).toContain('Starfsmaður 7')
      expect(html).toMatch(/<td>Starfsmaður 7<\/td>\s*<td>Kona<\/td>/)
      expect(html).not.toContain('Hlutlaust')
    })

    /**
     * On v5 the frozen `payDispersion` is measured against the fit over every
     * employee and holds kynsegin rows. The PDF must print the kynsegin-free
     * ábendingar instead, so this kynsegin row — in the result, but with no
     * usable men vs women fit to measure it against — never reaches the HTML.
     */
    it('prints no kynsegin ábending on a v5 report', async () => {
      const { service } = makeService({
        result: {
          calculationVersion: 'v5',
          neutralComparison: { available: true },
          wageGapDecomposition: {
            oskyrtAvailable: false,
            pooledFit: null,
            employees: [],
            oskyrtWithinBenchmark: null,
          },
          chartPoints: [],
          payDispersion: {
            available: true,
            blockers: [],
            population: 'ALL_EMPLOYEES',
            threshold: 2,
            cohortResidualSpreadPercentUp: 10,
            cohortResidualSpreadPercentDown: 10,
            employees: [
              {
                employeeOrdinal: 7,
                gender: GenderEnum.NEUTRAL,
                score: 300,
                regularHourlyWage: 2500,
                expectedHourlyWage: 4000,
                deviationPercent: -37.5,
                payStatus: PayStatusEnum.UNDERPAID,
                studentizedResidual: -2.4,
              },
            ],
            countBelowExpected: 1,
            countAboveExpected: 0,
            chanceCriticalSpreads: null,
          },
        },
      })

      await service.generateReportPdf('r1')

      const html = (setContentMock.mock.calls as unknown as [string][])[0][0]
      expect(html).not.toContain('Starfsmaður 7')
      expect(html).not.toContain('Hlutlaust')
    })

    /**
     * Not only "no kynsegin row": the ábendingar printed are the ones computed
     * as if kynsegin did not exist — against the men vs women fit. Keeping the
     * fit over every employee and merely dropping the kynsegin rows would
     * print different expected wages, and this test would catch it.
     */
    it('prints the ábendingar computed without kynsegin on a v5 report', async () => {
      const employee = (
        ordinal: number,
        gender: GenderEnum,
        score: number,
        hourlyWage: number,
      ): WageGapEmployeeInput => ({ ordinal, gender, score, hourlyWage })
      const core = computeSalaryAnalysisCore({
        benchmarkPercent: 3.9,
        employees: [
          // Men and women on one line, within the benchmark, so ábendingar
          // cover everyone: one man and one woman (7, 14) far below it.
          employee(1, GenderEnum.MALE, 200, 3100),
          employee(2, GenderEnum.MALE, 300, 3900),
          employee(3, GenderEnum.MALE, 400, 4500),
          employee(4, GenderEnum.MALE, 500, 5300),
          employee(5, GenderEnum.MALE, 600, 6100),
          employee(6, GenderEnum.MALE, 350, 4300),
          employee(7, GenderEnum.MALE, 450, 2600),
          employee(8, GenderEnum.FEMALE, 200, 3150),
          employee(9, GenderEnum.FEMALE, 300, 3850),
          employee(10, GenderEnum.FEMALE, 400, 4550),
          employee(11, GenderEnum.FEMALE, 500, 5250),
          employee(12, GenderEnum.FEMALE, 600, 6150),
          employee(13, GenderEnum.FEMALE, 350, 4250),
          employee(14, GenderEnum.FEMALE, 450, 2600),
          // Two kynsegin far above it, which move the fit over everyone.
          employee(15, GenderEnum.NEUTRAL, 250, 6500),
          employee(16, GenderEnum.NEUTRAL, 300, 7000),
        ],
      })
      const withoutNeutral = computePayDispersionWithoutNeutral(
        core.decomposition,
      )
      const overEveryone = computePayDispersion(
        core.decomposition,
        core.payDispersionBasis,
      )
      // The fixture must tell the two apart, or the test proves nothing.
      expect(withoutNeutral.employees.length).toBeGreaterThan(0)
      const differs = withoutNeutral.employees.some((row) => {
        const other = overEveryone.employees.find(
          (o) => o.employeeOrdinal === row.employeeOrdinal,
        )
        return (
          !other ||
          formatHourlyRate(other.expectedHourlyWage) !==
            formatHourlyRate(row.expectedHourlyWage)
        )
      })
      expect(differs).toBe(true)

      const { service } = makeService({
        result: {
          calculationVersion: 'v5',
          neutralComparison: core.neutralComparison,
          wageGapDecomposition: core.decomposition,
          chartPoints: [],
          payDispersion: overEveryone,
          payDispersionWithoutNeutral: withoutNeutral,
        },
      })

      await service.generateReportPdf('r1')

      const html = (setContentMock.mock.calls as unknown as [string][])[0][0]
      const printed = [
        ...html.matchAll(/<td>Starfsmaður (\d+)<\/td>[\s\S]*?<\/tr>/g),
      ]
      const printedRow = (ordinal: number) =>
        printed.find((m) => Number(m[1]) === ordinal)?.[0]
      for (const row of withoutNeutral.employees) {
        expect(printedRow(row.employeeOrdinal)).toContain(
          formatHourlyRate(row.expectedHourlyWage),
        )
      }
      expect(printed).toHaveLength(withoutNeutral.employees.length)
      expect(printedRow(15)).toBeUndefined()
      expect(printedRow(16)).toBeUndefined()
    })

    it('renders an equality report without fetching salary statistics or outliers', async () => {
      const { service, reportService, statisticsService } = makeService({
        type: ReportTypeEnum.EQUALITY,
      })

      const result = await service.generateReportPdf('r1')

      expect(Buffer.isBuffer(result.pdf)).toBe(true)
      expect(result.fileName).toBe('jafnrettisaaetlun-r1.pdf')
      expect(
        statisticsService.getRegularHourlyWageByScoreAll,
      ).not.toHaveBeenCalled()
      expect(reportService.getOutliers).not.toHaveBeenCalled()
    })

    describe('when the equality content is an uploaded PDF', () => {
      /*
       * The shared `pdfMock` returns three bytes, which is fine while nothing
       * parses the output — but this path merges it, so the cover render has to
       * be a real document. Restored by the suite-wide `clearAllMocks`.
       */
      const withRealCoverRender = async (coverPages = 1) => {
        pdfMock.mockResolvedValue(new Uint8Array(await makePdf(coverPages)))
      }

      it('merges the generated cover page in front of the uploaded plan', async () => {
        const { service, reportService } = makeService({
          type: ReportTypeEnum.EQUALITY,
          equalityReport: {
            id: 'eq1',
            contentType: EqualityContentTypeEnum.PDF,
            content: null,
          },
        })
        await withRealCoverRender()
        reportService.getEqualityContentPdf.mockResolvedValue({
          pdf: await makePdf(3),
          fileName: 'aaetlun.pdf',
        })

        const result = await service.generateReportPdf('r1')

        // One cover page plus the company's three — the whole point being that
        // the download carries the Directorate's metadata AND the plan.
        expect(await pageCount(result.pdf)).toBe(4)
        expect(result.fileName).toBe('jafnrettisaaetlun-r1.pdf')
      })

      it('reads the content from the LINKED equality report on a salary report', async () => {
        // A salary report's equality block is a different row, and its content
        // lives there — fetching by `report.id` would find nothing.
        const { service, reportService } = makeService({
          type: ReportTypeEnum.EQUALITY,
          equalityReport: {
            id: 'linked-eq',
            contentType: EqualityContentTypeEnum.PDF,
            content: null,
          },
        })
        await withRealCoverRender()
        reportService.getEqualityContentPdf.mockResolvedValue({
          pdf: await makePdf(1),
          fileName: 'aaetlun.pdf',
        })

        await service.generateReportPdf('r1')

        expect(reportService.getEqualityContentPdf).toHaveBeenCalledWith(
          'linked-eq',
        )
      })

      it('renders HTML content without fetching any uploaded PDF', async () => {
        const { service, reportService } = makeService({
          type: ReportTypeEnum.EQUALITY,
          equalityReport: {
            id: 'eq1',
            contentType: EqualityContentTypeEnum.HTML,
            content: '<p>efni</p>',
          },
        })

        await service.generateReportPdf('r1')

        expect(reportService.getEqualityContentPdf).not.toHaveBeenCalled()
      })

      it('throws when the stored PDF is unreadable', async () => {
        // Deliberate: `buildApprovalAttachments` catches this and mails the
        // approval notice without the attachment, which is the right trade on a
        // decision already committed. Swallowing it here would instead ship a
        // document with the plan silently missing.
        const { service, reportService } = makeService({
          type: ReportTypeEnum.EQUALITY,
          equalityReport: {
            id: 'eq1',
            contentType: EqualityContentTypeEnum.PDF,
            content: null,
          },
        })
        await withRealCoverRender()
        reportService.getEqualityContentPdf.mockResolvedValue({
          pdf: Buffer.from('%PDF- truncated garbage', 'ascii'),
          fileName: 'aaetlun.pdf',
        })

        await expect(service.generateReportPdf('r1')).rejects.toBeDefined()
      })
    })

    it('rejects reports with an unsupported type', async () => {
      const { service } = makeService({ type: 'UNKNOWN' })

      await expect(service.generateReportPdf('r1')).rejects.toBeInstanceOf(
        BadRequestException,
      )
    })

    it('paginates through all outlier pages for salary reports', async () => {
      const { service, reportService } = makeService()
      reportService.getOutliers
        .mockResolvedValueOnce({
          outliers: Array.from({ length: 200 }, () =>
            makeOutlier({ employeeOrdinal: 1 }),
          ),
          paging: makePaging({
            totalPages: 2,
            totalItems: 250,
            nextPage: 2,
            hasNextPage: true,
          }),
        })
        .mockResolvedValueOnce({
          outliers: Array.from({ length: 50 }, () =>
            makeOutlier({ employeeOrdinal: 2 }),
          ),
          paging: makePaging({
            page: 2,
            totalPages: 2,
            totalItems: 250,
            previousPage: 1,
            hasPreviousPage: true,
          }),
        })

      await service.generateReportPdf('r1')

      expect(reportService.getOutliers).toHaveBeenCalledTimes(2)
      expect(reportService.getOutliers).toHaveBeenNthCalledWith(2, 'r1', {
        page: 2,
        pageSize: 200,
      })
    })

    it('closes the browser even when rendering fails', async () => {
      const { service } = makeService()
      pdfMock.mockRejectedValueOnce(new Error('boom'))

      await expect(service.generateReportPdf('r1')).rejects.toThrow('boom')
      expect(closeMock).toHaveBeenCalled()
    })
  })

  /**
   * ⚠️ Regression guard. These documents are self-contained — inline SVG,
   * injected styles, nothing fetched — so there is no network to go idle, and
   * `networkidle0` waits for a silent window some Chromium builds never report
   * for such a page. It then fails the render with `Navigation timeout of 30000
   * ms exceeded`. Confirmed locally: `networkidle0`/`networkidle2` time out
   * against `/Applications/Chromium.app` while `load` produces a byte-identical
   * PDF in ~1.5s.
   *
   * This matters beyond a failed download: the approval path renders inside the
   * reviewer's request and swallows failures, so a hang means the company is
   * never told its report was approved.
   */
  it('waits for load, never for network idle', async () => {
    const { service } = makeService()

    await service.generateReportPdf('r1')

    expect(setContentMock).toHaveBeenCalledWith(expect.any(String), {
      waitUntil: 'load',
    })
  })

  /*
   * The renderer runs `--no-sandbox` Chromium inside the API container, and the
   * equality report's body is applicant-supplied markup. `equality-report-
   * template.spec.ts` covers the sanitising that keeps script out of the HTML;
   * these cover the second layer, which also stops a subresource fetch that
   * sanitising permits — `<img src="http://…">` survives the allow-list, and
   * `waitUntil: 'load'` would fetch it.
   */
  describe('renderer hardening', () => {
    it('disables JavaScript before setting the page content', async () => {
      const { service } = makeService()

      await service.generateReportPdf('r1')

      expect(setJavaScriptEnabledMock).toHaveBeenCalledWith(false)
      expect(setJavaScriptEnabledMock.mock.invocationCallOrder[0]).toBeLessThan(
        setContentMock.mock.invocationCallOrder[0],
      )
    })

    it('enables request interception before setting the page content', async () => {
      const { service } = makeService()

      await service.generateReportPdf('r1')

      expect(setRequestInterceptionMock).toHaveBeenCalledWith(true)
      expect(
        setRequestInterceptionMock.mock.invocationCallOrder[0],
      ).toBeLessThan(setContentMock.mock.invocationCallOrder[0])
    })

    it.each([
      ['http://169.254.169.254/latest/meta-data/', 'the metadata endpoint'],
      ['http://localhost:4100/api/v1/reports', 'an internal service'],
      ['https://example.com/beacon.png', 'an external beacon'],
      ['file:///etc/passwd', 'a local file'],
    ])('aborts %s (%s)', async (url) => {
      const { service } = makeService()
      await service.generateReportPdf('r1')

      const request = makeRequest(url)
      requestHandler?.(request)

      expect(request.abort).toHaveBeenCalled()
      expect(request.continue).not.toHaveBeenCalled()
    })

    it.each([
      ['data:image/png;base64,iVBORw0KGgo=', 'an inline image'],
      ['about:blank', 'the document setContent writes into'],
    ])('allows %s (%s)', async (url) => {
      const { service } = makeService()
      await service.generateReportPdf('r1')

      const request = makeRequest(url)
      requestHandler?.(request)

      expect(request.continue).toHaveBeenCalled()
      expect(request.abort).not.toHaveBeenCalled()
    })
  })

  describe('generateImprovementPlanPdf', () => {
    it('renders one outlier query per group, scoped by groupId', async () => {
      const { service, reportService } = makeService()
      reportService.getOutlierGroups.mockResolvedValue({
        groups: [
          makeGroup({ id: 'g1', name: 'Hópur A' }),
          makeGroup({ id: 'g2', name: 'Hópur B' }),
        ],
      })

      // Groups must actually have members — a memberless set is the data-fault
      // state the service now declines to render.
      // Uses the file's own helper rather than an ad-hoc literal: specs are
      // type-checked by neither `tsconfig.lib.json` (which excludes them) nor
      // ts-jest (`diagnostics: false`), so a partial DTO here is invisible.
      reportService.getOutliers.mockResolvedValue({
        outliers: [makeOutlier({ employeeOrdinal: 1 })],
        paging: makePaging(),
      })

      const result = await service.generateImprovementPlanPdf('r1')

      expect(result).not.toBeNull()
      expect(result?.fileName).toBe('urbotaaetlun-r1.pdf')
      // ⚠️ The `groupId` is the whole reason this document exists: without it
      // every group collapses into one flat table.
      expect(reportService.getOutliers).toHaveBeenCalledWith(
        'r1',
        expect.objectContaining({ groupId: 'g1' }),
      )
      expect(reportService.getOutliers).toHaveBeenCalledWith(
        'r1',
        expect.objectContaining({ groupId: 'g2' }),
      )
    })

    // Pre-v5 kynsegin were counted with women, so they can be in a v4
    // lágmarksmengi. The plan labels them as that report counted them.
    it('labels a kynsegin member as Kona on a pre-v5 report', async () => {
      const { service, reportService } = makeService({
        result: { calculationVersion: 'v4' },
      })
      reportService.getOutlierGroups.mockResolvedValue({
        groups: [makeGroup()],
      })
      reportService.getOutliers.mockResolvedValue({
        outliers: [
          makeOutlier({ employeeOrdinal: 7, gender: GenderEnum.NEUTRAL }),
        ],
        paging: makePaging(),
      })

      await service.generateImprovementPlanPdf('r1')

      const html = (setContentMock.mock.calls as unknown as [string][])[0][0]
      expect(html).toContain('<td>Kona</td>')
      expect(html).not.toContain('Hlutlaust')
    })

    /**
     * A compliant company has no plan to state, and its salary report already
     * carries that as a finding. A page whose only content is "engir hópar"
     * would read as a plan that failed to print.
     */
    it('returns null when the report has no outlier groups', async () => {
      const { service, reportService } = makeService()
      reportService.getOutlierGroups.mockResolvedValue({ groups: [] })

      await expect(service.generateImprovementPlanPdf('r1')).resolves.toBeNull()
      expect(reportService.getOutliers).not.toHaveBeenCalled()
    })

    /**
     * Groups with nothing assigned is a data fault, not a plan. Attaching a
     * document reading "Engir starfsmenn skráðir í þennan hóp" beside a salary
     * report rendering "Engar úrbætur nauðsynlegar" would tell the company two
     * different things in one email.
     */
    it('returns null when groups exist but none has members', async () => {
      const { service, reportService } = makeService()
      reportService.getOutlierGroups.mockResolvedValue({
        groups: [makeGroup({ id: 'g1', name: 'Hópur A' })],
      })
      reportService.getOutliers.mockResolvedValue({
        outliers: [],
        paging: makePaging(),
      })

      await expect(service.generateImprovementPlanPdf('r1')).resolves.toBeNull()
    })

    it('rejects an equality report, which has no outlier groups', async () => {
      const { service } = makeService({ type: ReportTypeEnum.EQUALITY })

      await expect(service.generateImprovementPlanPdf('r1')).rejects.toThrow(
        /not a salary report/,
      )
    })
  })
})
