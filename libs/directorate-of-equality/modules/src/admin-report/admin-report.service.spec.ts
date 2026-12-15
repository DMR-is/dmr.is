import { InternalServerErrorException } from '@nestjs/common'

import { ICompanyService } from '../company/company.service.interface'
import { IConfigService } from '../config/config.service.interface'
import { IReportCreateService } from '../report-create/report-create.service.interface'
import { SalaryAnalysisRequestDto } from '../report-statistics/dto/salary-analysis.request.dto'
import * as salaryAnalysisLib from '../report-statistics/lib/salary-analysis'
import { AdminReportService } from './admin-report.service'

// Isolate the service from the (already unit-tested) shared compute so these
// tests only assert the service's own responsibility: read the threshold from
// config and hand the parsed payload + threshold to the shared analyzer.
jest.mock('../report-statistics/lib/salary-analysis', () => {
  const actual = jest.requireActual('../report-statistics/lib/salary-analysis')
  return { ...actual, analyzeSalaryPayload: jest.fn() }
})

const analyzeSalaryPayloadMock =
  salaryAnalysisLib.analyzeSalaryPayload as jest.Mock

describe('AdminReportService.analyzeSalary', () => {
  const getSalaryDifferenceThresholdPercent = jest.fn()

  const service = new AdminReportService(
    {} as ICompanyService,
    {} as IReportCreateService,
    { getSalaryDifferenceThresholdPercent } as unknown as IConfigService,
  )

  const request = {
    parsed: { employees: [], roles: [], criteria: [] },
  } as unknown as SalaryAnalysisRequestDto

  beforeEach(() => {
    jest.clearAllMocks()
    getSalaryDifferenceThresholdPercent.mockResolvedValue(3.9)
  })

  it('reads the threshold config and delegates to the shared analyzer', async () => {
    const analysis = { outliers: [], regularHourlyWageByScoreAll: {} }
    analyzeSalaryPayloadMock.mockReturnValue(analysis)

    const result = await service.analyzeSalary('company-id', request)

    expect(getSalaryDifferenceThresholdPercent).toHaveBeenCalledTimes(1)
    expect(analyzeSalaryPayloadMock).toHaveBeenCalledWith(request.parsed, 3.9)
    expect(result).toBe(analysis)
  })

  it('propagates a threshold lookup failure', async () => {
    getSalaryDifferenceThresholdPercent.mockRejectedValueOnce(
      new InternalServerErrorException(),
    )

    await expect(service.analyzeSalary('company-id', request)).rejects.toThrow(
      InternalServerErrorException,
    )
    expect(analyzeSalaryPayloadMock).not.toHaveBeenCalled()
  })
})
