// Association annotations use a type-only alias — see `src/models.ts`.
import { BelongsTo, Column, DataType, ForeignKey } from 'sequelize-typescript'

import { MutableModel, MutableTable } from '@dmr.is/shared-models-base'

import type { CompanyModel as CompanyModelRef } from '../../company/models/company.model'
import { CompanyModel } from '../../company/models/company.model'
import { DoeModels } from '../../constants'
import {
  CompanyEmailChannelEnum,
  CompanyEmailRecipientStatusEnum,
} from './company-email.enums'
import type { CompanyEmailModel as CompanyEmailModelRef } from './company-email.model'
import { CompanyEmailModel } from './company-email.model'

/**
 * One company's place in a batch, resolved before the first message goes out and
 * updated as the send walks the list.
 *
 * Resolving up front rather than iterating a live query is what makes the
 * preview honest (the modal lists the rows the job will walk), the batch
 * resumable (PENDING rows state exactly what is left) and double-sending
 * impossible.
 *
 * `companyName` and `email` are snapshots, not projections of the company row:
 * correcting an address next week must not rewrite where last week's mail went.
 *
 * One row per address, which is usually but not always one row per company — a
 * single-company send may name several, and each is its own message, so no
 * recipient learns who else was written to. Hence the resume uniqueness is on
 * (batch, company, email).
 */
type CompanyEmailRecipientAttributes = {
  companyEmailId: string
  companyId: string
  companyName: string
  email: string | null
  status: CompanyEmailRecipientStatusEnum
  channel: CompanyEmailChannelEnum
  error: string | null
  sentAt: Date | null
  sendStartedAt: Date | null
}

type CompanyEmailRecipientCreateAttributes = {
  companyEmailId: string
  companyId: string
  companyName: string
  email?: string | null
  status: CompanyEmailRecipientStatusEnum
  channel?: CompanyEmailChannelEnum
  error?: string | null
  sentAt?: Date | null
  sendStartedAt?: Date | null
}

@MutableTable({ tableName: DoeModels.COMPANY_EMAIL_RECIPIENT })
export class CompanyEmailRecipientModel extends MutableModel<
  CompanyEmailRecipientAttributes,
  CompanyEmailRecipientCreateAttributes
> {
  @ForeignKey(() => CompanyEmailModel)
  @Column({ type: DataType.UUID, allowNull: false, field: 'company_email_id' })
  companyEmailId!: string

  @ForeignKey(() => CompanyModel)
  @Column({ type: DataType.UUID, allowNull: false, field: 'company_id' })
  companyId!: string

  @Column({ type: DataType.TEXT, allowNull: false, field: 'company_name' })
  companyName!: string

  /**
   * Null when no address could be resolved — no address on file, or skipped for
   * quarantine and none on file either. `status` is what says which.
   */
  @Column({ type: DataType.TEXT, allowNull: true })
  email!: string | null

  @Column({
    type: DataType.ENUM(...Object.values(CompanyEmailRecipientStatusEnum)),
    allowNull: false,
  })
  status!: CompanyEmailRecipientStatusEnum

  /**
   * How the row is delivered (see `CompanyEmailChannelEnum`), as the admin
   * chose it for the batch. A MAILBOX row is never emailed instead. Rows
   * from before 11 Dec 2026 may read EMAIL after a fallback from MAILBOX.
   */
  @Column({
    type: DataType.ENUM(...Object.values(CompanyEmailChannelEnum)),
    allowNull: false,
    defaultValue: CompanyEmailChannelEnum.EMAIL,
  })
  channel!: CompanyEmailChannelEnum

  /**
   * The SES failure or the mailbox outcome, verbatim: on a FAILED row (also
   * why a batch that ended early failed it) and an unconfirmed row (why it
   * is unconfirmed). Null otherwise, and cleared when a retry claims the row.
   */
  @Column({ type: DataType.TEXT, allowNull: true })
  error!: string | null

  @Column({ type: DataType.DATE, allowNull: true, field: 'sent_at' })
  sentAt!: Date | null

  /**
   * Set just before this recipient is sent and cleared when its outcome is
   * recorded. A PENDING row carrying it was cut off mid-send and may have
   * gone out: no retry takes it over and no sweep fails it. An email is
   * recorded EMAIL_UNCONFIRMED, a letter as its delivery record reads.
   */
  @Column({ type: DataType.DATE, allowNull: true, field: 'send_started_at' })
  sendStartedAt!: Date | null

  @BelongsTo(() => CompanyEmailModel, {
    foreignKey: 'companyEmailId',
    as: 'companyEmail',
  })
  companyEmail?: CompanyEmailModelRef

  @BelongsTo(() => CompanyModel, { foreignKey: 'companyId', as: 'company' })
  company?: CompanyModelRef
}
