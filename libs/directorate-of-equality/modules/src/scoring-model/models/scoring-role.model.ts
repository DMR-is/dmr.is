import {
  BelongsTo,
  Column,
  DataType,
  ForeignKey,
  HasMany,
} from 'sequelize-typescript'

import { MutableModel, MutableTable } from '@dmr.is/shared-models-base'

import { DoeModels } from '../../constants'
import type { ScoringModelModel as ScoringModelModelRef } from './scoring-model.model'
import { ScoringModelModel } from './scoring-model.model'
import { ScoringRoleStepModel } from './scoring-role-step.model'

type ScoringRoleAttributes = {
  scoringModelId: string
  title: string
  externalId: string | null
}

type ScoringRoleCreateAttributes = Omit<ScoringRoleAttributes, 'externalId'> &
  Partial<Pick<ScoringRoleAttributes, 'externalId'>>

/**
 * A job (starf) in the company's scoring model.
 *
 * A role owns the job-based criteria: every role carries exactly one step
 * assignment per job-based sub-criterion, and an employee's job-based score is
 * their role's. Employees own only the personal criteria.
 */
@MutableTable({ tableName: DoeModels.SCORING_ROLE })
export class ScoringRoleModel extends MutableModel<
  ScoringRoleAttributes,
  ScoringRoleCreateAttributes
> {
  @ForeignKey(() => ScoringModelModel)
  @Column({ type: DataType.UUID, allowNull: false, field: 'scoring_model_id' })
  scoringModelId!: string

  @Column({ type: DataType.TEXT, allowNull: false })
  title!: string

  /** The caller's own id for this row. Unique within the model. */
  @Column({ type: DataType.TEXT, allowNull: true, field: 'external_id' })
  externalId!: string | null

  @BelongsTo(() => ScoringModelModel, {
    foreignKey: 'scoringModelId',
    as: 'scoringModel',
  })
  scoringModel?: ScoringModelModelRef

  @HasMany(() => ScoringRoleStepModel, {
    foreignKey: 'scoringRoleId',
    as: 'stepAssignments',
  })
  stepAssignments?: ScoringRoleStepModel[]
}
