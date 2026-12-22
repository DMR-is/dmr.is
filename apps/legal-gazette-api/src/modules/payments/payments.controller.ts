import {
  Controller,
  Get,
  Inject,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common'
import { ApiBearerAuth } from '@nestjs/swagger'

import { TokenJwtAuthGuard } from '@dmr.is/shared-modules'

import { AdminAccess } from '#src/core/decorators/admin.decorator'
import { LGResponse } from '#src/core/decorators/lg-response.decorator'
import { AuthorizationGuard } from '#src/core/guards/authorization.guard'

import { TBRGetPaymentResponseDto } from '../tbr/dto/tbr.dto'
import {
  GetPaymentsDto,
  GetPaymentsQuery,
  SyncPaymentsResponseDto,
} from './dto/payments.dto'
import { IPaymentsService } from './payments.service.interface'

@Controller({
  path: '/payments',
  version: '1',
})
@ApiBearerAuth()
@UseGuards(TokenJwtAuthGuard, AuthorizationGuard)
@AdminAccess()
export class PaymentsController {
  constructor(
    @Inject(IPaymentsService)
    private readonly paymentsService: IPaymentsService,
  ) {}

  @Get('')
  @LGResponse({ operationId: 'getPaymentsList', type: GetPaymentsDto })
  async getPaymentsList(
    @Query() query: GetPaymentsQuery,
  ): Promise<GetPaymentsDto> {
    return this.paymentsService.getPayments(query)
  }

  @Get(':transactionId')
  @LGResponse({
    operationId: 'getPaymentByTransactionId',
    type: TBRGetPaymentResponseDto,
  })
  async getPaymentByTransactionId(
    @Param('transactionId') transactionId: string,
  ): Promise<TBRGetPaymentResponseDto> {
    return this.paymentsService.getPaymentByTransactionId(transactionId)
  }

  @Post('sync')
  @LGResponse({ operationId: 'syncPayments', type: SyncPaymentsResponseDto })
  async syncPayments(): Promise<SyncPaymentsResponseDto> {
    return this.paymentsService.syncPayments()
  }
}
