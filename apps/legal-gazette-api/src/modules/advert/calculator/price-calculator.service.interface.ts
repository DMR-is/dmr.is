import { GetApplicationAdvertPriceDto } from '#src/modules/applications/dto/application-extra.dto'
import { GetPaymentDataResponseDto } from '#src/modules/tbr/dto/tbr.dto'

export interface IPriceCalculatorService {
  getPaymentData(advertId: string): Promise<GetPaymentDataResponseDto>

  getEstimatedPriceForApplication(applicationId: string): Promise<number>
  getEstimatedPrice(advertId: string): Promise<number>
  getApplicationAdvertPrice(
    applicationId: string,
  ): Promise<GetApplicationAdvertPriceDto>

  getChargeCategory(nationalId: string): Promise<string>
}

export const IPriceCalculatorService = Symbol('IPriceCalculatorService')
