import {
  ApiDto,
  ApiNumber,
  ApiOptionalDto,
  ApiOptionalNumber,
} from '@dmr.is/decorators'

export class GenderBenefitsDto {
  @ApiNumber()
  averageBonusSalary!: number

  @ApiNumber()
  averageAdditionalSalary!: number

  @ApiNumber()
  averageTotal!: number

  @ApiNumber()
  medianBonusSalary!: number

  @ApiNumber()
  medianAdditionalSalary!: number

  @ApiNumber()
  medianTotal!: number

  @ApiNumber()
  count!: number
}

export class BenefitsBreakdownDto {
  @ApiDto(GenderBenefitsDto)
  male!: GenderBenefitsDto

  @ApiDto(GenderBenefitsDto, {
    description:
      'Women only from calculation v5; `neutral` holds kynsegin. A pre-v5 report (`calculationVersion` v1–v4) counts kynsegin here.',
  })
  female!: GenderBenefitsDto

  @ApiOptionalDto(GenderBenefitsDto, {
    nullable: true,
    description:
      'Kynsegin (calculation v5). Null when there are no kynsegin — the same switch as `neutralComparison`. `female` is women only. The three gaps below stay men vs women.',
  })
  neutral!: GenderBenefitsDto | null

  @ApiDto(GenderBenefitsDto)
  overall!: GenderBenefitsDto

  @ApiOptionalDto(GenderBenefitsDto, {
    nullable: true,
    description:
      'Samtals for men and women only — the "Karlar og konur" view, and what the salary PDF prints. Null when there are no kynsegin (then it would equal `overall`): the same switch as `neutral` and `neutralComparison`.',
  })
  overallWithoutNeutral!: GenderBenefitsDto | null

  @ApiOptionalNumber({ nullable: true })
  bonusWageGapPercent!: number | null

  @ApiOptionalNumber({ nullable: true })
  additionalWageGapPercent!: number | null

  @ApiOptionalNumber({ nullable: true })
  totalWageGapPercent!: number | null
}
