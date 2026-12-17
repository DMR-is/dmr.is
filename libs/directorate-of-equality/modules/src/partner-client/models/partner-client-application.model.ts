import { Column, DataType, ForeignKey } from 'sequelize-typescript'

import { MutableModel, MutableTable } from '@dmr.is/shared-models-base'

import { DoeModels } from '../../constants'
import { UserModel } from '../../user/models/user.model'
import type { PartnerClientApplicationDto } from '../dto/partner-client-application.dto'
import { PartnerClientModel } from './partner-client.model'
import { PartnerClientApplicationStatusEnum } from './partner-client-application.enums'

type PartnerClientApplicationAttributes = {
  nationalId: string
  name: string
  payrollSystemName: string
  submittedByNationalId: string
  submittedByName: string | null
  contactEmail: string | null
  status: PartnerClientApplicationStatusEnum
  decidedAt: Date | null
  decidedByUserId: string | null
  rejectionReason: string | null
  partnerClientId: string | null
}

type PartnerClientApplicationCreateAttributes = {
  nationalId: string
  name: string
  payrollSystemName: string
  submittedByNationalId: string
  submittedByName?: string | null
  contactEmail?: string | null
}

/**
 * An organisation asking to be approved as a partner client, submitted from
 * island.is My Pages. Identity comes from the login token: `nationalId` and
 * `name` are the organisation, `submittedBy*` the person who pressed submit.
 *
 * The row is its own audit record. A decision is stamped once, conditionally on
 * the row still being PENDING, and never rewritten. Applying again after a
 * rejection is a new row, so earlier decisions survive.
 *
 * Approval creates the `PartnerClientModel` in the same transaction and links
 * it here; nothing else may create one on an application's behalf.
 */
@MutableTable({ tableName: DoeModels.PARTNER_CLIENT_APPLICATION })
export class PartnerClientApplicationModel extends MutableModel<
  PartnerClientApplicationAttributes,
  PartnerClientApplicationCreateAttributes
> {
  @Column({ type: DataType.TEXT, allowNull: false, field: 'national_id' })
  nationalId!: string

  @Column({ type: DataType.TEXT, allowNull: false })
  name!: string

  @Column({
    type: DataType.TEXT,
    allowNull: false,
    field: 'payroll_system_name',
  })
  payrollSystemName!: string

  @Column({
    type: DataType.TEXT,
    allowNull: false,
    field: 'submitted_by_national_id',
  })
  submittedByNationalId!: string

  @Column({ type: DataType.TEXT, allowNull: true, field: 'submitted_by_name' })
  submittedByName!: string | null

  /** Where the decision is emailed. Optional; none means no email. */
  @Column({ type: DataType.TEXT, allowNull: true, field: 'contact_email' })
  contactEmail!: string | null

  @Column({
    type: DataType.ENUM(...Object.values(PartnerClientApplicationStatusEnum)),
    allowNull: false,
    defaultValue: PartnerClientApplicationStatusEnum.PENDING,
  })
  status!: PartnerClientApplicationStatusEnum

  @Column({ type: DataType.DATE, allowNull: true, field: 'decided_at' })
  decidedAt!: Date | null

  @ForeignKey(() => UserModel)
  @Column({ type: DataType.UUID, allowNull: true, field: 'decided_by_user_id' })
  decidedByUserId!: string | null

  @Column({ type: DataType.TEXT, allowNull: true, field: 'rejection_reason' })
  rejectionReason!: string | null

  @ForeignKey(() => PartnerClientModel)
  @Column({ type: DataType.UUID, allowNull: true, field: 'partner_client_id' })
  partnerClientId!: string | null

  static fromModel(
    model: PartnerClientApplicationModel,
    decidedByName: string | null = null,
  ): PartnerClientApplicationDto {
    return {
      id: model.id,
      nationalId: model.nationalId,
      name: model.name,
      payrollSystemName: model.payrollSystemName,
      submittedByNationalId: model.submittedByNationalId,
      submittedByName: model.submittedByName,
      contactEmail: model.contactEmail,
      status: model.status,
      createdAt: model.createdAt,
      decidedAt: model.decidedAt,
      decidedByUserId: model.decidedByUserId,
      decidedByName,
      rejectionReason: model.rejectionReason,
      partnerClientId: model.partnerClientId,
    }
  }

  fromModel(decidedByName: string | null = null): PartnerClientApplicationDto {
    return PartnerClientApplicationModel.fromModel(this, decidedByName)
  }
}
