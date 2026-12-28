// Association annotations use a type-only alias - see `models.md`.
import {
  BelongsTo,
  Column,
  DataType,
  DefaultScope,
  ForeignKey,
  HasMany,
  Scopes,
} from 'sequelize-typescript'

import { readStoredAdvertHtml } from '@dmr.is/legal-gazette-html/sanitize/readStoredAdvertHtml'
import {
  ApplicationTypeEnum,
  CommonApplicationAnswers,
  RecallBankruptcyApplicationAnswers,
  RecallDeceasedApplicationAnswers,
} from '@dmr.is/legal-gazette-schemas'
import { ParanoidModel, ParanoidTable } from '@dmr.is/shared-models-base'
import { get } from '@dmr.is/utils-shared/lodash/get'

import { LegalGazetteModels } from '../core/constants'
import { isEstateOpen } from '../core/utils/estate.util'
import { AdvertModel } from './advert.model'
import { AdvertPublicationModel } from './advert-publication.model'
// Type-only: `application.dto.ts` imports this module back for
// `ApplicationStatusEnum`, and the DTOs are only ever mapper return types here.
// See `models.md`.
import type { ApplicationDetailedDto, ApplicationDto } from './application.dto'
import type { CaseModel as CaseModelRef } from './case.model'
import { CaseModel } from './case.model'
import type { SettlementModel as SettlementModelRef } from './settlement.model'
import { SettlementModel } from './settlement.model'

export enum ApplicationStatusEnum {
  DRAFT = 'DRAFT',
  IN_PROGRESS = 'IN_PROGRESS',
  SUBMITTED = 'SUBMITTED',
  FINISHED = 'FINISHED',
}

// Duplicate of the canonical enum in @dmr.is/legal-gazette-schemas
// (libs/legal-gazette/schemas/src/lib/constants.ts) - keep both in sync.
export enum ApplicationRequirementStatementEnum {
  LIQUIDATORLOCATION = 'LIQUIDATOR_LOCATION',
  CUSTOMLIQUIDATORLOCATION = 'CUSTOM_LIQUIDATOR_LOCATION',
  CUSTOMLIQUIDATOREMAIL = 'CUSTOM_LIQUIDATOR_EMAIL',
  CUSTOMLIQUIDATORURL = 'CUSTOM_LIQUIDATOR_URL',
  CUSTOMOTHER = 'CUSTOM_OTHER',
}

export type ApplicationAnswers<
  T extends ApplicationTypeEnum = ApplicationTypeEnum,
> = {
  [ApplicationTypeEnum.COMMON]: CommonApplicationAnswers
  [ApplicationTypeEnum.RECALL_BANKRUPTCY]: RecallBankruptcyApplicationAnswers
  [ApplicationTypeEnum.RECALL_DECEASED]: RecallDeceasedApplicationAnswers
}[T]

/** The answers with the advert text of a common application as HTML. */
const readStoredAnswers = (model: ApplicationModel): ApplicationAnswers => {
  const answers = { ...model.answers }
  if (model.applicationType !== ApplicationTypeEnum.COMMON) return answers

  const { fields } = answers as CommonApplicationAnswers
  if (!fields?.html) return answers

  return {
    ...answers,
    fields: { ...fields, html: readStoredAdvertHtml(fields.html) },
  } as CommonApplicationAnswers
}

type BaseApplicationAttributes = {
  caseId: string
  settlementId: string | null
  applicantNationalId: string
  submittedByNationalId: string | null
  applicationType: ApplicationTypeEnum
  status: ApplicationStatusEnum
  answers: ApplicationAnswers
  adverts?: AdvertModel[]
  currentStep: number
}

export type ApplicationAttributes = BaseApplicationAttributes &
  ApplicationAnswers

export type ApplicationCreateAttributes = {
  caseId?: string
  settlementId?: string | null
  submittedByNationalId?: string | null
  applicantNationalId: string
  applicationType: ApplicationTypeEnum
  status?: ApplicationStatusEnum
  answers?: ApplicationAnswers
}

@ParanoidTable({ tableName: LegalGazetteModels.APPLICATION })
@DefaultScope(() => ({
  include: [{ model: SettlementModel, as: 'settlement' }],
  order: [['updatedAt', 'DESC']],
}))
@Scopes(() => ({
  listview: {
    include: [
      { model: SettlementModel, as: 'settlement' },
      {
        model: AdvertModel.scope('simpleview'),
        as: 'adverts',
        required: false,
        separate: true,
        include: [
          {
            model: AdvertPublicationModel,
            as: 'publications',
          },
        ],
      },
    ],
    order: [['updatedAt', 'DESC']],
  },
}))
export class ApplicationModel extends ParanoidModel<
  ApplicationAttributes,
  ApplicationCreateAttributes
> {
  @Column({
    type: DataType.UUID,
    allowNull: false,
  })
  @ForeignKey(() => CaseModel)
  caseId!: string

  @Column({
    type: DataType.UUID,
    allowNull: true,
    defaultValue: null,
  })
  @ForeignKey(() => SettlementModel)
  settlementId!: string | null

  @Column({
    type: DataType.TEXT,
    allowNull: false,
  })
  applicantNationalId!: string

  @Column({
    type: DataType.TEXT,
    allowNull: true,
  })
  submittedByNationalId!: string | null

  @Column({
    type: DataType.ENUM(...Object.values(ApplicationTypeEnum)),
    allowNull: false,
  })
  applicationType!: ApplicationTypeEnum

  @Column({
    type: DataType.ENUM(...Object.values(ApplicationStatusEnum)),
    allowNull: false,
    defaultValue: ApplicationStatusEnum.DRAFT,
  })
  status!: ApplicationStatusEnum

  @Column({
    type: DataType.INTEGER,
    allowNull: false,
    defaultValue: 0,
  })
  currentStep!: number

  @Column({
    type: DataType.JSONB,
    allowNull: false,
    defaultValue: {},
  })
  answers!: ApplicationAnswers

  @BelongsTo(() => CaseModel)
  case!: CaseModelRef

  @BelongsTo(() => SettlementModel)
  settlement?: SettlementModelRef

  @HasMany(() => AdvertModel)
  adverts?: AdvertModel[]

  get title() {
    if (this.applicationType === ApplicationTypeEnum.RECALL_DECEASED) {
      return 'Dánarbú'
    }

    if (this.applicationType === ApplicationTypeEnum.RECALL_BANKRUPTCY) {
      return 'Þrotabú'
    }

    const type = get(this.answers, 'fields.type.title', '')

    return `${type || 'Almenn auglýsing'}`
  }
  get subtitle() {
    if (
      this.applicationType === ApplicationTypeEnum.RECALL_DECEASED ||
      this.applicationType === ApplicationTypeEnum.RECALL_BANKRUPTCY
    ) {
      return get(this.answers, 'fields.settlementFields.name', '')
    }

    return get(this.answers, 'fields.caption', '')
  }

  /**
   * Whether the advertiser may still add Skiptafundur/Skiptalok adverts to this
   * estate. Only recall applications ever can, and only once their Innköllun
   * has been submitted.
   *
   * Requires `adverts` to be loaded; without them we cannot tell whether a
   * Skiptalok is already live, so we report false rather than risk letting a
   * duplicate through.
   */
  get canAddAdverts(): boolean {
    const isRecall =
      this.applicationType === ApplicationTypeEnum.RECALL_BANKRUPTCY ||
      this.applicationType === ApplicationTypeEnum.RECALL_DECEASED

    if (!isRecall || !this.adverts) {
      return false
    }

    // FINISHED counts as submitted: it is only ever an approximation of "estate
    // closed", and isEstateOpen is what actually decides. That also means an
    // application left FINISHED by a since-rejected Skiptalok reopens on its
    // own, with no backfill needed.
    const isSubmitted =
      this.status === ApplicationStatusEnum.SUBMITTED ||
      this.status === ApplicationStatusEnum.FINISHED

    return isSubmitted && isEstateOpen(this.adverts)
  }

  get previewTitle() {
    if (this.applicationType === ApplicationTypeEnum.RECALL_DECEASED) {
      return (
        'Innköllun dánarbús - ' +
        get(this.answers, 'fields.settlementFields.name', '')
      )
    }
    if (this.applicationType === ApplicationTypeEnum.RECALL_BANKRUPTCY) {
      return (
        'Innköllun þrotabús - ' +
        get(this.answers, 'fields.settlementFields.name', '')
      )
    }

    return get(this.answers, 'fields.caption', '')
  }

  static fromModel(model: ApplicationModel): ApplicationDto {
    return {
      id: model.id,
      deletedAt: model.deletedAt ?? undefined,
      createdAt: model.createdAt,
      updatedAt: model.updatedAt,
      caseId: model.caseId,
      applicantNationalId: model.applicantNationalId,
      submittedByNationalId: model.submittedByNationalId || undefined,
      status: model.status,
      title: model.title,
      type: model.applicationType,
      subtitle: model.subtitle,
      adverts:
        model.adverts?.flatMap((advert) => advert.fromModelToSimple()) || [],
      canAddAdverts: model.canAddAdverts,
      currentStep: model.currentStep,
    }
  }

  fromModel(): ApplicationDto {
    return ApplicationModel.fromModel(this)
  }

  static fromModelToDetailedDto(
    model: ApplicationModel,
  ): ApplicationDetailedDto {
    return {
      ...this.fromModel(model),
      answers: readStoredAnswers(model),
    }
  }

  fromModelToDetailedDto() {
    return ApplicationModel.fromModelToDetailedDto(this)
  }
}
