import { ApiNumber, ApiOptionalNumber } from '@dmr.is/decorators'

export class GenderWageGapDto {
  @ApiNumber()
  maleAverageSalary!: number

  @ApiNumber()
  femaleAverageSalary!: number

  @ApiNumber()
  overallAverageSalary!: number

  @ApiNumber()
  maleMedianSalary!: number

  @ApiNumber()
  femaleMedianSalary!: number

  @ApiNumber()
  overallMedianSalary!: number

  @ApiOptionalNumber({ nullable: true })
  averageWageGapPercent!: number | null

  @ApiNumber()
  maleCount!: number

  @ApiNumber()
  femaleCount!: number

  @ApiOptionalNumber({
    nullable: true,
    description: 'Kynsegin (v5). Null when there are no kynsegin.',
  })
  neutralAverageSalary!: number | null

  @ApiOptionalNumber({ nullable: true })
  neutralMedianSalary!: number | null

  @ApiNumber({
    description: 'Kynsegin headcount. `femaleCount` is women only.',
  })
  neutralCount!: number
}
