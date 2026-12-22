import { TBRGetPaymentResponseDto } from '../tbr/dto/tbr.dto'
import {
  GetPaymentsDto,
  GetPaymentsQuery,
  SyncPaymentsResponseDto,
} from './dto/payments.dto'

export interface IPaymentsService {
  getPayments(query: GetPaymentsQuery): Promise<GetPaymentsDto>

  getPaymentByTransactionId(
    transactionId: string,
  ): Promise<TBRGetPaymentResponseDto>

  syncPayments(): Promise<SyncPaymentsResponseDto>
}

export const IPaymentsService = Symbol('IPaymentsService')
