import { Type } from 'class-transformer'
import {
  ArrayMaxSize,
  IsArray,
  IsOptional,
  IsUUID,
  ValidateNested,
} from 'class-validator'

import { ApiProperty } from '@nestjs/swagger'

import { ApiBoolean, ApiString, ApiUUId } from '@dmr.is/decorators'

import { GetCompaniesQueryDto } from '../../company/dto/get-companies-query.dto'
import { CompanyEmailRecipientStatusEnum } from '../models/company-email.enums'
import { MAX_COMPANY_IDS } from './send-company-email.dto'

/**
 * Which companies the message modal should list. `filter` and `companyIds`
 * are exclusive and exactly one is required, as on the send.
 */
export class CompanyEmailCandidatesQueryDto {
  @ApiProperty({
    type: GetCompaniesQueryDto,
    required: false,
    description:
      'Every company the register list shows for this filter, unpaged — a search lifts the default hides exactly as it does on the list. Mutually exclusive with `companyIds`.',
  })
  @IsOptional()
  @ValidateNested()
  @Type(() => GetCompaniesQueryDto)
  filter?: GetCompaniesQueryDto

  @ApiProperty({
    type: String,
    isArray: true,
    required: false,
    description:
      'These companies, as the admin adds them to the list by hand. Ids that match nothing are absent from the result. Mutually exclusive with `filter`.',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_COMPANY_IDS)
  @IsUUID(undefined, { each: true })
  companyIds?: string[]
}

/** One company the modal lists, with what decides whether it can be reached. */
export class CompanyEmailCandidateDto {
  @ApiUUId()
  companyId!: string

  @ApiString()
  companyName!: string

  @ApiString({ description: 'Kennitala, unformatted.' })
  nationalId!: string

  // Required and nullable: always present, null when nothing is on file.
  @ApiProperty({
    type: String,
    nullable: true,
    description:
      'The stored contact address, or null when none is on file. Whether it can be sent to is `emailSkipReason`, not whether this is set.',
  })
  email!: string | null

  @ApiProperty({
    enum: CompanyEmailRecipientStatusEnum,
    enumName: 'CompanyEmailRecipientStatusEnum',
    nullable: true,
    description:
      'Why a MAILBOX send would skip this company (SKIPPED_MAILBOX_CLOSED or SKIPPED_QUARANTINED), or null when it would be sent. Computed by the rule the send applies.',
  })
  mailboxSkipReason!: CompanyEmailRecipientStatusEnum | null

  @ApiProperty({
    enum: CompanyEmailRecipientStatusEnum,
    enumName: 'CompanyEmailRecipientStatusEnum',
    nullable: true,
    description:
      'Why an EMAIL send to the stored address would skip this company (SKIPPED_NO_EMAIL or SKIPPED_QUARANTINED), or null when it would be sent. Computed by the rule the send applies, so a stored value that is not one address counts as none.',
  })
  emailSkipReason!: CompanyEmailRecipientStatusEnum | null
}

export class CompanyEmailCandidatesDto {
  @ApiProperty({ type: CompanyEmailCandidateDto, isArray: true })
  candidates!: CompanyEmailCandidateDto[]

  @ApiBoolean({
    description:
      'Whether the island.is mailbox can reach anyone at all: `ONESYSTEMS_ENABLED` is on and the allowlist is not empty. False means the mailbox option should be unavailable.',
  })
  mailboxAvailable!: boolean
}
