import { plainToInstance } from 'class-transformer'
import { Op, Transaction } from 'sequelize'
import { Sequelize } from 'sequelize-typescript'

import {
  BadRequestException,
  forwardRef,
  HttpStatus,
  Inject,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
  PayloadTooLargeException,
} from '@nestjs/common'
import { InjectModel } from '@nestjs/sequelize'

import {
  ApplicationEvent,
  ApplicationStates,
  AttachmentTypeParam,
  DEFAULT_PAGE_SIZE,
  MAX_ATTACHMENT_SIZE,
} from '@dmr.is/constants'
import { LogAndHandle, Transactional } from '@dmr.is/decorators'
import { type Logger, LOGGER_PROVIDER } from '@dmr.is/logging'
import {
  AdvertTemplateDetails,
  AdvertTemplateType,
  Application,
  CaseActionEnum,
  CaseCommunicationStatus,
  CasePriceResponse,
  GetAdvertTemplateResponse,
  GetApplicationAdverts,
  GetApplicationAdvertsQuery,
  GetApplicationAttachmentsResponse,
  GetApplicationCaseResponse,
  GetApplicationResponse,
  GetComments,
  PostApplicationAttachmentBody,
  PostApplicationComment,
  PresignedUrlResponse,
  S3UploadFilesResponse,
  UpdateApplicationBody,
  UpdateCaseBody,
  UserDto,
} from '@dmr.is/shared-dto'
import { IAWSService } from '@dmr.is/shared-modules'
import { ResultWrapper } from '@dmr.is/types'
import {
  generatePaging,
  getLimitAndOffset,
  getTemplate,
  getTemplateDetails,
} from '@dmr.is/utils-server/serverUtils'
import {
  type ApplicationCallbackPath,
  applicationCallbackUrl as buildApplicationCallbackUrl,
  InvalidCallbackUrlError,
} from '@dmr.is/utils-server/xroadUtils'
import { sanitizeAdvertHtml } from '@dmr.is/utils-shared/html/sanitizeAdvertHtml'

import { AdditionalPartiesService } from '../additional-parties'
import { AdvertMainTypeModel, AdvertTypeModel } from '../advert-type/models'
import { IAttachmentService } from '../attachments/attachment.service.interface'
import { ApplicationCaller } from '../auth/application-party'
import { IAuthService } from '../auth/auth.service.interface'
import { ICaseService } from '../case/case.service.interface'
import { ICommentServiceV2 } from '../comment/v2'
import {
  AdvertCategoryModel,
  AdvertDepartmentModel,
  AdvertModel,
} from '../journal/models'
import { limitPageSize } from '../paging/limit-page-size'
import { IPriceService } from '../price/price.service.interface'
import { ISignatureService } from '../signature/signature.service.interface'
import { IUtilityService } from '../utility/utility.service.interface'
import { applicationAdvertMigrate } from './migrations/application-advert.migrate'
import { IApplicationService } from './application.service.interface'
import { applicationCaseMigrate } from './migrations'
import { wordBufferToHtml } from './utils'

const LOGGING_CATEGORY = 'application-service'

const REGULATION_APPLICATION_TYPES = [
  'base_regulation',
  'amending_regulation',
] as const

function isRegulationApplication(application: Application): boolean {
  return REGULATION_APPLICATION_TYPES.includes(
    application.answers
      .applicationType as (typeof REGULATION_APPLICATION_TYPES)[number],
  )
}

@Injectable()
export class ApplicationService implements IApplicationService {
  constructor(
    @Inject(LOGGER_PROVIDER) private readonly logger: Logger,
    @Inject(IAttachmentService)
    private readonly attachmentService: IAttachmentService,
    @Inject(forwardRef(() => IUtilityService))
    private readonly utilityService: IUtilityService,
    @Inject(forwardRef(() => ICommentServiceV2))
    private readonly commentService: ICommentServiceV2,
    @Inject(forwardRef(() => ICaseService))
    private readonly caseService: ICaseService,
    @Inject(IAuthService)
    private readonly authService: IAuthService,
    @Inject(ISignatureService)
    private readonly signatureService: ISignatureService,
    @Inject(IPriceService)
    private readonly priceService: IPriceService,
    @Inject(IAWSService)
    private readonly s3Service: IAWSService,
    private readonly additionalPartiesService: AdditionalPartiesService,
    @InjectModel(AdvertModel) private readonly advertModel: typeof AdvertModel,
    private readonly sequelize: Sequelize,
  ) {
    this.logger.info('Using ApplicationService')
  }
  async getApplicationCase(
    applicationId: string,
  ): Promise<ResultWrapper<GetApplicationCaseResponse>> {
    const caseLookup =
      await this.utilityService.caseLookupByApplicationId(applicationId)

    if (!caseLookup.result.ok) {
      return ResultWrapper.err({
        code: 404,
        message: 'Case not found',
      })
    }

    const migrated = applicationCaseMigrate(caseLookup.result.value)

    return ResultWrapper.ok({
      applicationCase: migrated,
    })
  }

  // The application carries answers and national ids: never log it
  @LogAndHandle({ logArgs: false })
  async getPrice(
    application: Application,
  ): Promise<ResultWrapper<CasePriceResponse>> {
    try {
      return await this.priceService.getFeeForApplication(application)
    } catch (error) {
      return ResultWrapper.err({
        code: 500,
        message: `Fee calculation failed on application<${application.id}>. ${error}`,
      })
    }
  }

  /**
   * Builds the island.is application-callback URL for one application id.
   *
   * Defence in depth, not a live hole: every caller today either validates the
   * id as a UUID before it gets here (`UUIDValidationPipe`, or
   * `ApplicationOwnershipGuard`, which runs ahead of the pipe) or reads it from
   * `case_case.application_id`, a `UUID NOT NULL` column. This makes the sink
   * safe on its own so that stops being load-bearing — concatenated raw, a
   * `..` payload would be normalised away by `fetch`'s URL parser and redirect
   * an authenticated call, carrying the DMR service account's bearer token and
   * `X-Road-Client` header, at any other service the X-Road gateway can route
   * to. That is a live vulnerability in the sibling DoE flow, where the id is
   * a free-form applicant-supplied column.
   */
  private applicationCallbackUrl(
    id: string,
    path: ApplicationCallbackPath = '',
  ): string {
    try {
      return buildApplicationCallbackUrl(
        `${process.env.XROAD_ISLAND_IS_PATH}`,
        id,
        path,
      )
    } catch (error) {
      if (error instanceof InvalidCallbackUrlError) {
        this.logger.error(error.message, {
          category: LOGGING_CATEGORY,
          applicationId: id,
        })
        // A missing or malformed XROAD_ISLAND_IS_PATH is our misconfiguration,
        // not the caller's: reporting it as a 400 would send operators looking
        // at the request instead of the deploy.
        throw error.reason === 'invalid-base-path'
          ? new InternalServerErrorException(
              'Application system is not configured correctly',
            )
          : new BadRequestException('Invalid application id')
      }
      throw error
    }
  }

  @LogAndHandle()
  async getApplication(
    id: string,
  ): Promise<ResultWrapper<GetApplicationResponse>> {
    const res = await this.authService.xroadFetch(
      this.applicationCallbackUrl(id),
      {
        method: 'GET',
      },
    )

    if (!res.ok) {
      // The status alone does not say why island.is refused: the reason is in
      // the body. Error bodies are not guaranteed to be JSON, so read text.
      const resInfo = await res.text().catch(() => '')
      let details: unknown
      try {
        details = JSON.parse(resInfo)
      } catch {
        // Not JSON, e.g. an ingress error page; cap it so it cannot flood logs.
        details = resInfo.slice(0, 2000)
      }
      this.logger.error(
        `Appliction.service.getApplication, could not get application<${id}>`,
        {
          applicationId: id,
          statusCode: res.status,
          statusText: res.statusText,
          // Set by the X-Road security server: the error header only when the
          // failure is X-Road's own, the request id so island.is can find the call.
          xroadError: res.headers.get('x-road-error'),
          xroadRequestId: res.headers.get('x-road-request-id'),
          details,
          category: LOGGING_CATEGORY,
        },
      )
      return ResultWrapper.err({
        code: res.status,
        message: `Application<${id}> not found`,
      })
    }

    const raw = await res.json()

    const application = plainToInstance(Application, raw)

    return ResultWrapper.ok({
      application,
    })
  }

  @LogAndHandle()
  async submitApplication(
    id: string,
    event: ApplicationEvent,
  ): Promise<ResultWrapper> {
    const res = await this.authService.xroadFetch(
      this.applicationCallbackUrl(id, 'submit'),
      {
        method: 'PUT',
        body: new URLSearchParams({
          event: event,
        }),
      },
    )

    if (!res.ok) {
      throw new InternalServerErrorException(
        `Could not submit application<${id}>`,
      )
    }

    return ResultWrapper.ok()
  }

  @LogAndHandle()
  async reopenApplication(id: string): Promise<ResultWrapper> {
    const { application } = (await this.getApplication(id)).unwrap()

    if (application.state !== ApplicationStates.SUBMITTED) {
      throw new BadRequestException(
        `Application<${id}> cannot be re-opened from state<${application.state}>, only submitted applications can be re-opened`,
      )
    }

    return this.submitApplication(id, ApplicationEvent.Edit)
  }

  @LogAndHandle()
  async updateApplication(
    id: string,
    answers: UpdateApplicationBody,
  ): Promise<ResultWrapper> {
    const res = await this.authService.xroadFetch(
      this.applicationCallbackUrl(id),
      {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(answers),
      },
    )

    if (!res.ok) {
      // A response body can only be consumed once, and error bodies are not
      // guaranteed to be JSON — read it as text and parse it ourselves.
      const resInfo = await res.text()
      let details: unknown = resInfo
      try {
        details = JSON.parse(resInfo)
      } catch {
        // Not JSON; log the raw text.
      }
      const { status, statusText } = res
      this.logger.warn(`Could not update application<${id}>`, {
        category: LOGGING_CATEGORY,
        details,
        statusCode: status,
        statusText,
      })

      switch (res.status) {
        case 400: {
          throw new BadRequestException()
        }
        case 404: {
          throw new NotFoundException(`Application<${id}> not found`)
        }
        default: {
          throw new InternalServerErrorException(
            `Could not update application<${id}>, ${resInfo}`,
          )
        }
      }
    }

    return ResultWrapper.ok()
  }

  /**
   * Posts an application.
   * If case with the given applicationId does not exist, it will be created.
   * If case with the given applicationId already exists, it will be reposted.
   *
   * @param application - The application to be posted, already fetched and authorised.
   * @param caller - Who is posting; checked against the involved party the
   * case is filed for (the answers' on create, the existing case's on re-post).
   * @returns A `ResultWrapper` containing the result of the operation.
   * @throws {InternalServerErrorException} If an error occurs while posting the application.
   */
  // The application carries answers and national ids: never log it
  @LogAndHandle({ logArgs: false })
  @Transactional()
  async postApplication(
    application: Application,
    caller: ApplicationCaller,
    transaction?: Transaction,
  ): Promise<ResultWrapper> {
    const applicationId = application.id
    const caseResult = await this.utilityService.caseLookupByApplicationId(
      applicationId,
      transaction,
    )

    // Only a missing case means "not posted yet". Any other failure below
    // throws, so the transaction rolls back instead of committing half a
    // re-post, and a 404 from a later step cannot create a duplicate case.
    if (!caseResult.result.ok && caseResult.result.error.code === 404) {
      return await this.caseService.createCaseByApplication(application, caller)
    }

    const caseLookup = caseResult.unwrap()

    const partyCheck = await this.caseService.checkSubmitterMayFileFor(
      application,
      caller,
      caseLookup.involvedParty.id,
      caseLookup.involvedParty.nationalId,
    )
    if (!partyCheck.result.ok) {
      return ResultWrapper.err(partyCheck.result.error)
    }

    const updateBody = await this.buildUpdateCaseBody(
      caseLookup.id,
      applicationId,
      application,
    )

    ResultWrapper.unwrap(
      await this.caseService.updateCase(caseLookup.id, updateBody, transaction),
    )

    await this.additionalPartiesService.syncCaseAdditionalParties(
      caseLookup.id,
      application,
      transaction,
      caseLookup.advertId,
    )

    const commStatus = ResultWrapper.unwrap(
      await this.utilityService.caseCommunicationStatusLookup(
        CaseCommunicationStatus.HasAnswers,
        transaction,
      ),
    )

    ResultWrapper.unwrap(
      await this.caseService.updateCaseCommunicationStatus(
        caseLookup.id,
        {
          statusId: commStatus.id,
        },
        transaction,
      ),
    )

    ResultWrapper.unwrap(
      await this.commentService.createSubmitComment(
        caseLookup.id,
        {
          institutionCreatorId: caseLookup.involvedParty.id,
        },
        transaction,
      ),
    )

    ResultWrapper.unwrap(
      await this.caseService.createCaseHistory(caseLookup.id, transaction),
    )

    return ResultWrapper.ok()
  }

  private async getMainTextAttachment(
    applicationId: string,
  ): Promise<string | null> {
    const applicationAttachment =
      await this.attachmentService.getApplicationAttachment(
        applicationId,
        '2d60e8b3-b75a-45ae-bfed-817fe8e25fc2', // Type Meginmál
      )

    if (
      !applicationAttachment.result.ok ||
      !applicationAttachment.result.value
    ) {
      return null
    }

    const mainTextBasePath = `applications/${applicationId}/meginmal/`
    const filename =
      applicationAttachment.result.value.attachment.fileName ??
      applicationAttachment.result.value.attachment.originalFileName

    const file = (
      await this.s3Service.getObjectBuffer(
        `${mainTextBasePath}${filename}`,
        undefined,
        { maxBytes: MAX_ATTACHMENT_SIZE },
      )
    ).result

    if (file.ok) {
      return await wordBufferToHtml(file.value)
    }

    if (file.error.code === HttpStatus.PAYLOAD_TOO_LARGE) {
      throw new PayloadTooLargeException(
        'Main text file size exceeds the limit of 20MB.',
      )
    }

    this.logger.info('No main text attachment found for application', {
      category: LOGGING_CATEGORY,
      applicationId,
    })
    return null
  }

  /**
   * Builds the UpdateCaseBody for either ad or regulation applications.
   * Both types use answers.advert data for shared fields.
   * Regulation applications additionally set applicationType and regulationDraftId.
   */
  private async buildUpdateCaseBody(
    caseId: string,
    applicationId: string,
    application: Application,
  ): Promise<UpdateCaseBody> {
    // For ad applications, optionally convert Word doc to HTML
    if (!isRegulationApplication(application)) {
      try {
        if (application.answers.misc?.mainTextAsFile) {
          const mainTextAsHtml = await this.getMainTextAttachment(applicationId)
          if (mainTextAsHtml) {
            application.answers.advert.html = mainTextAsHtml
          }
        }
      } catch (e) {
        // A file over the limit refuses the post. After any other failure the
        // post goes ahead with the text in the answers.
        if (e instanceof PayloadTooLargeException) {
          throw e
        }
      }
    }

    const isRegulation = isRegulationApplication(application)
    const { html } = application.answers.advert

    return {
      caseId,
      applicationId,
      advertTitle: application.answers.advert.title,
      departmentId: application.answers.advert?.department?.id,
      advertTypeId: application.answers.advert?.type?.id,
      requestedPublicationDate: application.answers.advert?.requestedDate,
      message: application.answers.advert?.message,
      // The template stores categories as entities. Bare ids are accepted
      // defensively: island.is validation should have rejected the old
      // write-back that sent them, but stored answers are not re-validated.
      categoryIds: application.answers.advert?.categories?.map((c) =>
        typeof c === 'string' ? c : c.id,
      ),
      // A missing value leaves the text of the case as it is.
      advertHtml: html && sanitizeAdvertHtml(html),
      ...(isRegulation
        ? {
            applicationType: application.answers.applicationType,
            ...(application.answers.regulation?.draftId && {
              regulationDraftId: application.answers.regulation.draftId,
            }),
          }
        : {}),
    }
  }

  /**
   * Returns list of available advert template types.
   *
   * @returns A `ResultWrapper` containing an array of available types.
   */
  @LogAndHandle()
  @Transactional()
  async getApplicationAdvertTemplates(): Promise<
    ResultWrapper<AdvertTemplateDetails[]>
  > {
    const res = getTemplateDetails()

    return ResultWrapper.ok(res)
  }

  /**
   * Creates an advert template.
   * If no available value is provided for type, it will return 'AUGLÝSING' as default.
   *
   * @param type - The type of advert requested.
   * @returns A `ResultWrapper` containing the result of the operation.
   */
  @LogAndHandle()
  @Transactional()
  async getApplicationAdvertTemplate(
    input: AdvertTemplateType,
  ): Promise<ResultWrapper<GetAdvertTemplateResponse>> {
    const res = getTemplate(input.type)

    return ResultWrapper.ok(res)
  }

  /**
   * Retrieves the comments of an application.
   * @param applicationId - The id of the application.
   * @returns A `ResultWrapper` containing the comments of the application.
   */
  @LogAndHandle()
  async getComments(
    applicationId: string,
  ): Promise<ResultWrapper<GetComments>> {
    const caseResponse = (
      await this.utilityService.caseLookupByApplicationId(applicationId)
    ).unwrap()

    const comments = ResultWrapper.unwrap(
      await this.commentService.getComments(
        caseResponse.id,
        {
          action: [
            CaseActionEnum.COMMENT_APPLICATION,
            CaseActionEnum.COMMENT_EXTERNAL,
          ],
        },
        caseResponse.involvedPartyId,
      ),
    )

    return ResultWrapper.ok(comments)
  }

  /**
   * Handles comment submissions from the application system.
   * @param applicationId - The id of the application.
   * @param commentBody - The body of the comment.
   * @returns A `ResultWrapper.ok()`.
   */
  @LogAndHandle()
  async postComment(
    applicationId: string,
    body: PostApplicationComment,
    UserDto: UserDto,
  ): Promise<ResultWrapper> {
    const caseLookup = (
      await this.utilityService.caseLookupByApplicationId(applicationId)
    ).unwrap()

    ResultWrapper.unwrap(
      await this.commentService.createApplicationComment(caseLookup.id, {
        applicationUserCreatorId: UserDto.id,
        comment: body.comment,
        applicationUserName: body.applicationUserName,
      }),
    )

    await this.caseService.updateCaseCommunicationStatusByStatus(
      caseLookup.id,
      CaseCommunicationStatus.HasAnswers,
    )

    return ResultWrapper.ok()
  }

  @LogAndHandle()
  async uploadAttachments(
    applicationId: string,
    files: Array<Express.Multer.File>,
  ): Promise<ResultWrapper<S3UploadFilesResponse>> {
    const uploadedFiles = (
      await this.s3Service.uploadApplicationAttachments(applicationId, files)
    ).unwrap()

    return ResultWrapper.ok({
      files: uploadedFiles,
    })
  }

  @LogAndHandle()
  async getPresignedUrl(
    key: string,
  ): Promise<ResultWrapper<PresignedUrlResponse>> {
    const urlRes = ResultWrapper.unwrap(
      await this.s3Service.getPresignedUrl(key),
    )
    return ResultWrapper.ok({
      url: urlRes.url,
      cdn: process.env.ADVERTS_CDN_URL,
      key,
    })
  }

  /**
   * Used to add an attachment to an application.
   * When an attachment is uploaded from the application system (with presigned url)
   * this method is called to store the attachment in the database.
   * @param applicationId id of the application
   * @param fileName name of the file ex. dummy
   * @param originalFileName original name of the file ex. dummy.pdf
   * @param fileFormat format of the file ex. pdf
   * @param fileExtension extension of the file ex. pdf
   * @param fileLocation the s3 url where the file is stored
   * @param fileSize size of the file in bytes
   * @param transaction
   * @returns
   */
  @LogAndHandle()
  @Transactional()
  async addApplicationAttachment(
    applicationId: string,
    type: AttachmentTypeParam,
    body: PostApplicationAttachmentBody,
    transaction?: Transaction,
  ): Promise<ResultWrapper> {
    let caseId: string | null = null
    try {
      const caseLookup =
        await this.utilityService.caseLookupByApplicationId(applicationId)

      if (caseLookup.result.ok) {
        caseId = caseLookup.result.value.id
      }
    } catch (e) {
      // Display a warning when no case is found.
      // This is not an error, as the case might not exist yet, and that's perfectly fine.
      // No transactional rollback is needed.
      this.logger.warn('Could not find case for application', {
        category: LOGGING_CATEGORY,
        error: e,
      })
    }

    const applicationAttachmentCreation =
      await this.attachmentService.createAttachment({
        params: {
          applicationId: applicationId,
          attachmentType: type,
          body: body,
        },
        transaction,
      })

    if (!applicationAttachmentCreation.result.ok) {
      this.logger.error('Could not create attachment', {
        category: LOGGING_CATEGORY,
        error: applicationAttachmentCreation.result.error,
      })
      return ResultWrapper.err({
        code: 500,
        message: 'Could not create attachment',
      })
    }

    if (caseId) {
      await this.attachmentService.createCaseAttachment(
        caseId,
        applicationAttachmentCreation.result.value.id,
        transaction,
      )
    }

    return ResultWrapper.ok()
  }

  @LogAndHandle()
  async getApplicationAttachments(
    applicationId: string,
    type: AttachmentTypeParam,
  ): Promise<ResultWrapper<GetApplicationAttachmentsResponse>> {
    const attachments = (
      await this.attachmentService.getAttachments(applicationId, type)
    ).unwrap()

    return ResultWrapper.ok(attachments)
  }

  @LogAndHandle()
  @Transactional()
  async deleteApplicationAttachment(
    applicationId: string,
    key: string,
    transaction?: Transaction,
  ): Promise<ResultWrapper> {
    return await this.attachmentService.deleteAttachmentByKey(
      applicationId,
      key,
      transaction,
    )
  }

  @LogAndHandle()
  @Transactional()
  async getApplicationAdverts(
    query: GetApplicationAdvertsQuery,
    transaction?: Transaction,
  ): Promise<ResultWrapper<GetApplicationAdverts>> {
    const { limit, offset } = getLimitAndOffset({
      page: query?.page,
      pageSize: limitPageSize(query?.pageSize ?? DEFAULT_PAGE_SIZE),
    })

    const whereClause = {}

    if (query?.search) {
      Object.assign(whereClause, {
        [Op.or]: [
          {
            subject: {
              [Op.iLike]: `%${query.search}%`,
            },
          },
        ],
      })
    }

    const adverts = await this.advertModel.findAndCountAll({
      distinct: true,
      limit,
      offset,
      attributes: [
        'id',
        'subject',
        'documentHtml',
        'publicationYear',
        'serialNumber',
      ],
      where: whereClause,
      include: [
        {
          model: AdvertDepartmentModel,
          attributes: ['id', 'title', 'slug'],
        },
        {
          model: AdvertTypeModel,
          attributes: ['id', 'title', 'slug'],
          include: [
            {
              model: AdvertMainTypeModel,
              attributes: ['id', 'title', 'slug'],
              required: false,
            },
          ],
        },
        {
          model: AdvertCategoryModel,
          attributes: ['id', 'title', 'slug'],
        },
      ],
      order: [
        ['publicationYear', 'DESC'],
        ['serialNumber', 'DESC'],
      ],
      transaction,
    })

    const migrated = adverts.rows.map((advert) =>
      applicationAdvertMigrate(advert),
    )

    const paging = generatePaging(migrated, offset + 1, limit, adverts.count)

    return ResultWrapper.ok({
      adverts: migrated,
      paging,
    })
  }
}
