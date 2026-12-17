import { ApiProperty } from '@nestjs/swagger'

export class SubscriptionFeeDto {
  @ApiProperty({
    type: Number,
    description: 'The annual subscription fee in ISK, as billed',
  })
  amount!: number
}
