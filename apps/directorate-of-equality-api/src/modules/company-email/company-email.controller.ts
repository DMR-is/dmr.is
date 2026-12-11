import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from '@nestjs/common'
import { ApiBearerAuth, ApiParam, ApiTags } from '@nestjs/swagger'

import {
  CompanyEmailCandidatesDto,
  CompanyEmailCandidatesQueryDto,
  CompanyEmailDto,
  CompanyEmailPreviewDto,
  DiscardCompanyEmailAttachmentDto,
  ICompanyEmailService,
  PresignCompanyEmailAttachmentDto,
  SendCompanyEmailDto,
  SendCompanyEmailResponseDto,
} from '@dmr.is/doe-modules/company-email'
import { PresignUploadResponseDto } from '@dmr.is/doe-modules/import-upload'
import { UserModel } from '@dmr.is/doe-modules/user'
import { TokenJwtAuthGuard } from '@dmr.is/shared-modules'

import { CurrentAdminUser } from '../../core/decorators/current-admin-user.decorator'
import { DoeResponse } from '../../core/decorators/doe-response.decorator'
import { AdminGuard } from '../../core/guards/admin/admin.guard'

/**
 * Admin-authored mail to companies.
 *
 * Guarded exactly like `CompanyController` — any active reviewer, EDITOR or
 * ADMIN. Deliberately consistent with the rest of the company surface, where
 * every mutation (fines, quarantine, register status) is open to the same
 * people. Tightening the bulk send to ADMIN is a one-line change here plus an
 * entry in `ADMIN_ONLY_HANDLERS`, if the Directorate later wants that.
 */
@Controller({
  path: 'company-emails',
  version: '1',
})
@ApiTags('Company Emails')
@ApiBearerAuth()
@UseGuards(TokenJwtAuthGuard, AdminGuard)
export class CompanyEmailController {
  constructor(
    @Inject(ICompanyEmailService)
    private readonly companyEmailService: ICompanyEmailService,
  ) {}

  @Post('attachments/presign')
  @HttpCode(HttpStatus.OK)
  @DoeResponse({
    operationId: 'presignCompanyEmailAttachment',
    type: PresignUploadResponseDto,
    description:
      'Staging target for one attachment. The client PUTs the file to the returned URL, then passes `key` back with the send.',
  })
  async presignAttachment(
    @Body() body: PresignCompanyEmailAttachmentDto,
  ): Promise<PresignUploadResponseDto> {
    return this.companyEmailService.presignAttachment(body)
  }

  @Post('attachments/discard')
  @HttpCode(HttpStatus.NO_CONTENT)
  @DoeResponse({
    operationId: 'discardCompanyEmailAttachment',
    status: HttpStatus.NO_CONTENT,
    description:
      'Delete a staged attachment the admin removed, or cancelled the whole message with, before it was sent. Best-effort and idempotent — a key already gone is still a success. Refused unless the key sits inside the mail-attachment prefix, so it cannot be aimed at an import workbook. Never call it for an attachment already submitted with a batch: until the archive runs, the staged object is that message’s only copy.',
  })
  async discardAttachment(
    @Body() body: DiscardCompanyEmailAttachmentDto,
  ): Promise<void> {
    return this.companyEmailService.discardAttachment(body)
  }

  @Post('candidates')
  @HttpCode(HttpStatus.OK)
  @DoeResponse({
    operationId: 'getCompanyEmailCandidates',
    type: CompanyEmailCandidatesDto,
    description:
      'The companies the message modal lists: every match of the register filter as the list shows it (a search lifts the default hides), or the named companies. Each carries its stored address, quarantine and whether the island.is mailbox is open, so the modal can warn about the companies the chosen channel cannot reach before anything is sent. A POST because it takes the filter as a body.',
  })
  async candidates(
    @Body() body: CompanyEmailCandidatesQueryDto,
  ): Promise<CompanyEmailCandidatesDto> {
    return this.companyEmailService.candidates(body)
  }

  @Post('preview')
  @HttpCode(HttpStatus.OK)
  @DoeResponse({
    operationId: 'previewCompanyEmail',
    type: CompanyEmailPreviewDto,
    description:
      'Resolve the recipients without writing or sending anything. Returns both the companies that will receive the message and the ones excluded, with the reason — the excluded list is what explains any gap between the count on the button and the count actually written to.',
  })
  async preview(
    @Body() body: SendCompanyEmailDto,
  ): Promise<CompanyEmailPreviewDto> {
    return this.companyEmailService.preview(body)
  }

  @Post()
  @HttpCode(HttpStatus.ACCEPTED)
  @DoeResponse({
    operationId: 'sendCompanyEmail',
    status: HttpStatus.ACCEPTED,
    type: SendCompanyEmailResponseDto,
    description:
      '202, not 200: recipients are resolved and recorded inside the request, and the sending runs after the commit. The returned counts describe what was queued, not what was delivered — a send addressed at the whole register takes minutes, and holding the request open for it would time out and report a false failure for mail that went out. Per-recipient outcomes land on each company timeline.',
  })
  async send(
    @Body() body: SendCompanyEmailDto,
    @CurrentAdminUser() admin: UserModel,
  ): Promise<SendCompanyEmailResponseDto> {
    return this.companyEmailService.send(body, admin.id)
  }

  @Post(':id/companies/:companyId/retry')
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiParam({ name: 'id', type: String })
  @ApiParam({ name: 'companyId', type: String })
  @DoeResponse({
    operationId: 'retryCompanyEmailRecipient',
    status: HttpStatus.ACCEPTED,
    successDescription:
      'Accepted: the send runs after the commit; the outcome lands on the company timeline.',
    include404: true,
    description:
      "Send a message again to one company, to every address of it whose delivery FAILED: same channel, same text and attachments. The batch keeps its status and the sender's copy is not sent again. Allowed once the batch has ended. A mailbox retry reuses the batch's delivery key, so One files the letter at most once: a filed letter resumes at the send step, and a key that spent its attempts is re-armed. 400 when the company has no FAILED row (sent, retried, or possibly delivered), a retry of it is still under way, the batch is still sending or waiting for the resume task, the company is quarantined, the mailbox is no longer open for it, or a call to One may be under way, was cut off, or ended uncertain.",
  })
  async retryRecipient(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Param('companyId', new ParseUUIDPipe()) companyId: string,
    @CurrentAdminUser() admin: UserModel,
  ): Promise<void> {
    return this.companyEmailService.retryRecipient(id, companyId, admin.id)
  }

  @Get(':id')
  @ApiParam({ name: 'id', type: String })
  @DoeResponse({
    operationId: 'getCompanyEmail',
    type: CompanyEmailDto,
    include404: true,
    description:
      'A sent message, read back — backs the company timeline expanding a CUSTOM_EMAIL_* entry into what was actually sent.',
  })
  async getById(
    @Param('id', new ParseUUIDPipe()) id: string,
  ): Promise<CompanyEmailDto> {
    return this.companyEmailService.getById(id)
  }
}
