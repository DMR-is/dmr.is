import { ApiDto, ApiDtoArray, ApiString, ApiUUId } from '@dmr.is/decorators'

import { ApiExternalId, ApiOptionalExternalId } from './external-id.decorators'
import { ScoringCriterionDto } from './scoring-criterion.dto'
import { ScoringModelValidationDto } from './scoring-validation.dto'

export class ScoringRoleStepAssignmentDto {
  @ApiUUId()
  subCriterionId!: string

  @ApiUUId()
  stepId!: string
}

export class ScoringRoleDto {
  @ApiUUId()
  id!: string

  @ApiExternalId()
  externalId!: string | null

  @ApiString()
  title!: string

  @ApiDtoArray(ScoringRoleStepAssignmentDto)
  stepAssignments!: ScoringRoleStepAssignmentDto[]
}

export class ScoringModelSummaryDto {
  @ApiUUId()
  id!: string

  @ApiExternalId()
  externalId!: string | null

  @ApiString()
  name!: string
}

export class ScoringModelDto {
  @ApiUUId()
  id!: string

  @ApiExternalId()
  externalId!: string | null

  @ApiString()
  name!: string

  @ApiDtoArray(ScoringCriterionDto)
  criteria!: ScoringCriterionDto[]

  @ApiDtoArray(ScoringRoleDto)
  roles!: ScoringRoleDto[]

  @ApiDto(ScoringModelValidationDto, {
    description:
      'Whether the model is complete enough to file against, and every reason it is not. Returned on reads and on every write, including the write that caused it — an `INVALID` model is the normal intermediate state while one is being authored, not a failed call.',
  })
  validation!: ScoringModelValidationDto
}

export class GetScoringModelsResponseDto {
  @ApiDtoArray(ScoringModelSummaryDto)
  models!: ScoringModelSummaryDto[]
}

export class CreateScoringModelDto {
  @ApiString({ minLength: 1 })
  name!: string

  @ApiOptionalExternalId('the company’s scoring models')
  externalId?: string | null
}
