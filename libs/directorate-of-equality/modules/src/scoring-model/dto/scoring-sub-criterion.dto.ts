import { Max, Min } from 'class-validator'

import {
  ApiDtoArray,
  ApiNumber,
  ApiOptionalNumber,
  ApiOptionalString,
  ApiString,
  ApiUUId,
} from '@dmr.is/decorators'

import {
  MAX_DESCRIPTION_LENGTH,
  MAX_TITLE_LENGTH,
  MAX_WEIGHT,
  MIN_WEIGHT,
} from '../../report-excel/workbook.schema'
import { ApiExternalId, ApiOptionalExternalId } from './external-id.decorators'

/**
 * Why `weight` carries `@Min` and `@Max` in both DTOs below.
 *
 * The weight rules on a whole model compare sums. These are the bounds on one
 * weight, the same ones the filing gate applies. `100` is legal, when a model has
 * one sub-criterion.
 */

export class ScoringSubCriterionStepDto {
  @ApiUUId()
  id!: string

  @ApiExternalId()
  externalId!: string | null

  @ApiNumber({
    description:
      'Position on this sub-criterion’s scale, from 1. Contiguous: the step score is derived from (stepOrder / number of steps), so a gap would put a step above the scale’s own maximum.',
  })
  stepOrder!: number

  @ApiString()
  description!: string
}

export class ScoringSubCriterionDto {
  @ApiUUId()
  id!: string

  @ApiExternalId()
  externalId!: string | null

  @ApiString()
  title!: string

  @ApiString()
  description!: string

  @ApiNumber({
    description:
      'The only weight in the model that reaches a score. Every sub-criterion weight across the whole model sums to 100.',
  })
  weight!: number

  @ApiDtoArray(ScoringSubCriterionStepDto)
  steps!: ScoringSubCriterionStepDto[]
}

export class CreateScoringSubCriterionDto {
  @ApiString({ minLength: 1, maxLength: MAX_TITLE_LENGTH })
  title!: string

  @ApiString({ minLength: 1, maxLength: MAX_DESCRIPTION_LENGTH })
  description!: string

  @ApiNumber({ minimum: MIN_WEIGHT, maximum: MAX_WEIGHT })
  @Min(MIN_WEIGHT)
  @Max(MAX_WEIGHT)
  weight!: number

  @ApiOptionalExternalId('the scoring model’s sub-criteria')
  externalId?: string | null
}

/**
 * PATCH semantics: an omitted key is left alone, never cleared. The fields use
 * the `ApiOptional*` decorators rather than `required: false`, which only
 * relaxes the published document — class-validator still refuses the request.
 */
export class UpdateScoringSubCriterionDto {
  @ApiOptionalString({ minLength: 1, maxLength: MAX_TITLE_LENGTH })
  title?: string

  @ApiOptionalString({ minLength: 1, maxLength: MAX_DESCRIPTION_LENGTH })
  description?: string

  @ApiOptionalNumber({ minimum: MIN_WEIGHT, maximum: MAX_WEIGHT })
  @Min(MIN_WEIGHT)
  @Max(MAX_WEIGHT)
  weight?: number

  @ApiOptionalExternalId('the scoring model’s sub-criteria')
  externalId?: string | null
}
