import { Op } from 'sequelize'
import * as z from 'zod'

import { BadRequestException, Inject, Injectable } from '@nestjs/common'
import { InjectModel } from '@nestjs/sequelize'

import { type DMRUser } from '@dmr.is/island-auth-nest/dmrUser'
import {
  ApplicationTypeEnum,
  DIVISION_MEETING_NOTICE_MESSAGE,
  FIRST_DIVISION_MEETING_MESSAGE,
  getFirstDivisionMeetingMinDay,
  isDivisionMeetingNoticeSufficient,
  isFirstDivisionMeetingDateAllowed,
  isOnOrAfterEarliestPublishingDay,
  PUBLISHING_DATE_CUTOFF_MESSAGE,
  recallBankruptcyAnswersRefined,
  recallDeceasedAnswersRefined,
  SettlementType,
} from '@dmr.is/legal-gazette-schemas'
import { type Logger, LOGGER_PROVIDER } from '@dmr.is/logging'
import { getNextValidPublishingDate } from '@dmr.is/utils-server/dateUtils'
import { toCalendarDate } from '@dmr.is/utils-shared/date/calendarDate'

import {
  RECALL_BANKRUPTCY_ADVERT_TYPE_ID,
  RECALL_CATEGORY_ID,
  RECALL_DECEASED_ADVERT_TYPE_ID,
} from '../../../core/constants'
import {
  liveDivisionEndingWhere,
  notTerminatedWhere,
} from '../../../core/utils/estate.util'
import { AdvertModel, AdvertTemplateType } from '../../../models/advert.model'
import { AdvertPublicationModel } from '../../../models/advert-publication.model'
import {
  ApplicationModel,
  ApplicationStatusEnum,
} from '../../../models/application.model'
import { CategoryDefaultIdEnum } from '../../../models/category.model'
import { SettlementModel } from '../../../models/settlement.model'
import { TypeIdEnum } from '../../../models/type.model'
import { IAdvertService } from '../../advert/advert.service.interface'
import { CreateAdvertInternalDto } from '../../advert/dto/advert.dto'
import { CreateSettlementDto } from '../../settlement/dto/settlement.dto'
import {
  CreateDivisionEndingDto,
  CreateDivisionMeetingDto,
  GetMinDateResponseDto,
} from '../dto/application-extra.dto'
import { IRecallApplicationService } from './recall-application.service.interface'

const LOGGING_CONTEXT = 'RecallApplicationService'

type DivisionMeetingBaseline =
  | { kind: 'held'; advertId: string }
  | { kind: 'first'; advertId: string; firstPublication: Date }
  | { kind: 'unknown' }

@Injectable()
export class RecallApplicationService implements IRecallApplicationService {
  constructor(
    @Inject(LOGGER_PROVIDER) private logger: Logger,
    @Inject(IAdvertService) private advertService: IAdvertService,
    @InjectModel(AdvertModel) private advertModel: typeof AdvertModel,
    @InjectModel(ApplicationModel)
    private applicationModel: typeof ApplicationModel,
  ) {}

  /**
   * Nothing may be added to an estate once a Skiptalok is live, so this backs
   * both the Skiptafundur and the Skiptalok endpoints.
   *
   * The check is deliberately on the adverts and not on application.status:
   * status only says whether a Skiptalok was ever published, so on its own it
   * would keep an estate closed after its Skiptalok had been rejected.
   */
  private async assertEstateOpen(applicationId: string): Promise<void> {
    const liveDivisionEnding = await this.advertModel.findOne({
      attributes: ['id'],
      where: liveDivisionEndingWhere(applicationId),
    })

    if (!liveDivisionEnding) {
      return
    }

    this.logger.warn(
      `Cannot add adverts to an estate that already has a division ending advert`,
      {
        context: LOGGING_CONTEXT,
        applicationId: applicationId,
        advertId: liveDivisionEnding.id,
      },
    )

    throw new BadRequestException('Estate already has a division ending advert')
  }

  /**
   * Same-day publishing closes at noon. The date pickers only enforce that when
   * they render, so a form left open past noon, or a direct API call, could
   * otherwise still book the same day.
   */
  private assertPublishingDateOpen(
    applicationId: string,
    publishingDate: Date,
    advertKind: string,
  ): void {
    if (isOnOrAfterEarliestPublishingDay(publishingDate)) {
      return
    }

    this.logger.warn(
      `Rejected ${advertKind} scheduled before the earliest publishing day`,
      {
        context: LOGGING_CONTEXT,
        applicationId: applicationId,
        publishingDate: String(publishingDate),
      },
    )

    throw new BadRequestException(PUBLISHING_DATE_CUTOFF_MESSAGE)
  }

  /**
   * The date pickers only offer days from the first-meeting minimum, so a
   * direct API call could otherwise still book a first skiptafundur too early.
   */
  private async assertFirstDivisionMeetingDateAllowed(
    applicationId: string,
    meetingDate: Date,
  ): Promise<void> {
    const baseline = await this.findDivisionMeetingBaseline(applicationId)

    if (
      baseline.kind !== 'first' ||
      isFirstDivisionMeetingDateAllowed(baseline.firstPublication, meetingDate)
    ) {
      return
    }

    this.logger.warn(
      'Rejected first division meeting before the minimum after the recall',
      {
        context: LOGGING_CONTEXT,
        applicationId: applicationId,
        firstPublication: baseline.firstPublication.toISOString(),
        meetingDate: String(meetingDate),
      },
    )

    throw new BadRequestException(FIRST_DIVISION_MEETING_MESSAGE)
  }

  private cloneSettlement(
    settlement: SettlementModel,
    overrides: Partial<CreateSettlementDto> = {},
  ): CreateSettlementDto {
    return {
      settlementType: settlement.type,
      liquidatorName: settlement.liquidatorName,
      liquidatorLocation: settlement.liquidatorLocation,
      recallRequirementStatementLocation:
        settlement.liquidatorRecallStatementLocation ?? undefined,
      recallRequirementStatementType:
        settlement.liquidatorRecallStatementType ?? undefined,
      name: settlement.name,
      nationalId: settlement.nationalId,
      address: settlement.address,
      declaredClaims: settlement.declaredClaims ?? undefined,
      deadline: settlement.deadline ?? undefined,
      dateOfDeath: settlement.dateOfDeath ?? undefined,
      endingDate: settlement.endingDate ?? undefined,
      partnerNationalId: settlement.partnerNationalId ?? undefined,
      partnerName: settlement.partnerName ?? undefined,
      partnerDateOfDeath: settlement.partnerDateOfDeath ?? undefined,
      companies: settlement.companies,
      ...overrides,
    }
  }
  async addDivisionMeeting(
    applicationId: string,
    body: CreateDivisionMeetingDto,
    user: DMRUser,
  ): Promise<void> {
    this.assertPublishingDateOpen(
      applicationId,
      body.scheduledAt,
      'division meeting',
    )

    if (
      !isDivisionMeetingNoticeSufficient(body.scheduledAt, body.meetingDate)
    ) {
      this.logger.warn(
        'Rejected division meeting published with less than the minimum notice',
        {
          context: LOGGING_CONTEXT,
          applicationId: applicationId,
          publishingDate: String(body.scheduledAt),
          meetingDate: String(body.meetingDate),
        },
      )

      throw new BadRequestException(DIVISION_MEETING_NOTICE_MESSAGE)
    }

    const application = await this.applicationModel.findOneOrThrow({
      where: {
        id: applicationId,
        applicationType: {
          [Op.or]: [
            ApplicationTypeEnum.RECALL_BANKRUPTCY,
            ApplicationTypeEnum.RECALL_DECEASED,
          ],
        },
      },
    })

    if (!application.settlement) {
      this.logger.error(
        `Cannot create division meeting advert without settlement on application`,
        {
          context: LOGGING_CONTEXT,
          applicationId: applicationId,
        },
      )
      throw new BadRequestException('Settlement not set on application')
    }

    await this.assertEstateOpen(applicationId)
    await this.assertFirstDivisionMeetingDateAllowed(
      applicationId,
      body.meetingDate,
    )

    const advert = await this.advertService.createAdvert({
      applicationId: application.id,
      templateType:
        application.applicationType === ApplicationTypeEnum.RECALL_BANKRUPTCY
          ? AdvertTemplateType.DIVISION_MEETING_BANKRUPTCY
          : AdvertTemplateType.DIVISION_MEETING_DECEASED,
      caseId: application.caseId,
      categoryId: CategoryDefaultIdEnum.DIVISION_MEETINGS,
      createdBy: user.name,
      createdByNationalId: user.nationalId,
      signature: {
        ...body.signature,
        date: body.signature?.date ? new Date(body.signature.date) : undefined,
      },
      divisionMeetingDate: body.meetingDate,
      divisionMeetingLocation: body.meetingLocation,
      typeId: TypeIdEnum.DIVISION_MEETING,
      title: `Skiptafundur - ${application.settlement.name}`,
      additionalText: body.additionalText,
      content: body.content,
      settlement: this.cloneSettlement(application.settlement),
      communicationChannels: application.answers.communicationChannels,
      scheduledAt: [body.scheduledAt],
    })

    if (advert.settlement?.id) {
      await application.update({ settlementId: advert.settlement.id })
    }
  }

  async addDivisionEnding(
    applicationId: string,
    body: CreateDivisionEndingDto,
    user: DMRUser,
  ): Promise<void> {
    this.logger.info('Adding division ending advert for application', {
      context: LOGGING_CONTEXT,
      applicationId: applicationId,
    })

    this.assertPublishingDateOpen(
      applicationId,
      body.scheduledAt,
      'division ending',
    )

    // The Skiptalok inherits its urskurdardagur from the Innkollun, so it has to
    // come from the Innkollun that actually ran: without an order and a status
    // filter Postgres decided which row won, and a rejected or superseded one
    // could hand over a date the public never saw.
    const { judgementDate, courtDistrictId } =
      await this.advertModel.findOneOrThrow({
        attributes: ['id', 'judgementDate', 'courtDistrictId'],
        where: {
          applicationId: applicationId,
          typeId: {
            [Op.in]: [
              RECALL_BANKRUPTCY_ADVERT_TYPE_ID,
              RECALL_DECEASED_ADVERT_TYPE_ID,
            ],
          },
          ...notTerminatedWhere,
        },
        order: [['createdAt', 'DESC']],
      })

    if (!judgementDate) {
      this.logger.error(
        `Cannot create division ending advert without judgement date set on recall advert`,
        {
          context: LOGGING_CONTEXT,
          applicationId: applicationId,
        },
      )
      throw new BadRequestException('Judgement date not set on recall advert')
    }

    // FINISHED is accepted alongside SUBMITTED because it only records that a
    // Skiptalok was once published; assertEstateOpen below is what decides
    // whether one is still live. That also lets an application left FINISHED by
    // a since-rejected Skiptalok take a replacement without a backfill.
    const application = await this.applicationModel.findOne({
      where: {
        id: applicationId,
        status: {
          [Op.in]: [
            ApplicationStatusEnum.SUBMITTED,
            ApplicationStatusEnum.FINISHED,
          ],
        },
        applicationType: {
          [Op.or]: [
            ApplicationTypeEnum.RECALL_BANKRUPTCY,
            ApplicationTypeEnum.RECALL_DECEASED,
          ],
        },
      },
    })

    if (!application) {
      this.logger.error(
        `Cannot create division ending advert for application that has not been submitted`,
        {
          context: LOGGING_CONTEXT,
          applicationId: applicationId,
        },
      )
      throw new BadRequestException('Application has not been submitted')
    }

    if (!application.settlement) {
      this.logger.error(
        `Cannot create division ending advert without settlement on application`,
        {
          context: LOGGING_CONTEXT,
          applicationId: applicationId,
        },
      )
      throw new BadRequestException('Settlement not set on application')
    }

    await this.assertEstateOpen(applicationId)

    const advert = await this.advertService.createAdvert({
      applicationId: application.id,
      caseId: application.caseId,
      typeId: TypeIdEnum.DIVISION_ENDING,
      categoryId: CategoryDefaultIdEnum.DIVISION_ENDINGS,
      templateType: AdvertTemplateType.DIVISION_ENDING,
      createdBy: user.name,
      createdByNationalId: user.nationalId,
      signature: {
        ...body.signature,
        date: body.signature?.date ? new Date(body.signature.date) : undefined,
      },
      content: body.content,
      title: `Skiptalok - ${application.settlement.name}`,
      additionalText: body.additionalText,
      settlement: this.cloneSettlement(application.settlement, {
        declaredClaims: body.declaredClaims,
        endingDate: body.endingDate,
      }),
      courtDistrictId: courtDistrictId ?? undefined,
      judgementDate: judgementDate,
      communicationChannels: application.answers.communicationChannels,
      scheduledAt: [body.scheduledAt],
    })

    // The application is deliberately not marked FINISHED here. Creating a
    // Skiptalok is only a request to close the estate; it is closed when the
    // advert actually publishes, which DivisionEndingPublishedListener handles.
    // Writing it here left the estate closed even when an editor went on to
    // reject the advert, locking the advertiser out of a replacement.
    await application.update({
      settlementId: advert.settlement?.id ?? application.settlementId,
    })
  }
  /**
   * Whether the next skiptafundur of an estate is its first, and if so when
   * its recall was first published. A meeting is held once a live skiptafundur
   * advert exists, or the recall itself set one.
   *
   * `unknown` means no published recall was found to count from.
   */
  private async findDivisionMeetingBaseline(
    applicationId: string,
  ): Promise<DivisionMeetingBaseline> {
    const divisionMeeting = await this.advertModel.findOne({
      attributes: ['id'],
      where: {
        applicationId: applicationId,
        typeId: TypeIdEnum.DIVISION_MEETING,
        ...notTerminatedWhere,
      },
    })

    if (divisionMeeting) {
      return { kind: 'held', advertId: divisionMeeting.id }
    }

    const firstRecallAdvert = await this.advertModel.findOne({
      attributes: ['id', 'divisionMeetingDate', 'createdAt'],
      where: {
        applicationId: applicationId,
        typeId: {
          [Op.in]: [
            RECALL_BANKRUPTCY_ADVERT_TYPE_ID,
            RECALL_DECEASED_ADVERT_TYPE_ID,
          ],
        },
        ...notTerminatedWhere,
      },
      order: [['createdAt', 'ASC NULLS LAST']],
      include: [
        {
          required: true,
          as: 'publications',
          model: AdvertPublicationModel,
          attributes: ['id', 'scheduledAt', 'publishedAt'],
          limit: 1,
          order: [
            ['publishedAt', 'ASC NULLS LAST'],
            ['scheduledAt', 'ASC'],
          ],
        },
      ],
    })

    if (!firstRecallAdvert || firstRecallAdvert.publications.length === 0) {
      this.logger.warn(`No published recall advert found for application`, {
        context: LOGGING_CONTEXT,
        applicationId: applicationId,
        advertId: firstRecallAdvert?.id,
      })

      return { kind: 'unknown' }
    }

    if (firstRecallAdvert.divisionMeetingDate) {
      return { kind: 'held', advertId: firstRecallAdvert.id }
    }

    const [firstPublication] = firstRecallAdvert.publications

    return {
      kind: 'first',
      advertId: firstRecallAdvert.id,
      firstPublication: new Date(
        firstPublication.publishedAt ?? firstPublication.scheduledAt,
      ),
    }
  }

  /**
   * The first skiptafundur may not be held before two months and a week after
   * the recall's first publication. Any later one needs only a week's notice
   * from its own publication, which addDivisionMeeting checks, so it has no
   * floor here beyond the next publishing day.
   */
  async getMinDateForDivisionMeeting(
    applicationId: string,
  ): Promise<GetMinDateResponseDto> {
    const baseline = await this.findDivisionMeetingBaseline(applicationId)

    if (baseline.kind !== 'first') {
      return { minDate: getNextValidPublishingDate() }
    }

    const minDate = getNextValidPublishingDate(
      getFirstDivisionMeetingMinDay(baseline.firstPublication),
    )

    this.logger.debug(`Setting first division meeting min date`, {
      context: LOGGING_CONTEXT,
      applicationId: applicationId,
      advertId: baseline.advertId,
      firstPublication: baseline.firstPublication.toISOString(),
      minDate: minDate.toISOString(),
    })

    return { minDate }
  }

  async submitRecallApplication(
    applicationId: string,
    user: DMRUser,
  ): Promise<void> {
    const application = await this.applicationModel.findOneOrThrow({
      where: {
        id: applicationId,
        applicationType: {
          [Op.or]: [
            ApplicationTypeEnum.RECALL_BANKRUPTCY,
            ApplicationTypeEnum.RECALL_DECEASED,
          ],
        },
      },
      include: [AdvertModel],
    })

    let data

    let settlementOverrides: Partial<CreateSettlementDto> = {}

    switch (application.applicationType) {
      case ApplicationTypeEnum.RECALL_BANKRUPTCY: {
        const check = recallBankruptcyAnswersRefined.safeParse(
          application.answers,
        )

        if (!check.success) {
          this.logger.error('Failed to parse application answers', {
            context: 'ApplicationService',
            applicationId: application.id,
            error: z.treeifyError(check.error),
          })
          throw new BadRequestException('Invalid application data')
        }

        data = check.data
        settlementOverrides = {
          deadline: data.fields.settlementFields.deadlineDate
            ? toCalendarDate(
                new Date(data.fields.settlementFields.deadlineDate),
              )
            : undefined,
        }
        break
      }
      case ApplicationTypeEnum.RECALL_DECEASED: {
        const check = recallDeceasedAnswersRefined.safeParse(
          application.answers,
        )

        if (!check.success) {
          this.logger.error('Failed to parse application answers', {
            context: LOGGING_CONTEXT,
            applicationId: application.id,
            error: z.treeifyError(check.error),
          })
          throw new BadRequestException('Invalid application data')
        }

        data = check.data
        settlementOverrides = {
          dateOfDeath: check.data.fields.settlementFields.dateOfDeath
            ? toCalendarDate(
                new Date(check.data.fields.settlementFields.dateOfDeath),
              )
            : undefined,
          settlementType: check.data.fields.settlementFields
            .type as SettlementType,
          partnerName:
            check.data.fields.settlementFields.partnerName ?? undefined,
          partnerNationalId:
            check.data.fields.settlementFields.partnerNationalId ?? undefined,
          partnerDateOfDeath: check.data.fields.settlementFields
            .partnerDateOfDeath
            ? toCalendarDate(
                new Date(check.data.fields.settlementFields.partnerDateOfDeath),
              )
            : undefined,
        }
        break
      }
      default:
        this.logger.warn(
          `Attempted to submit recall application with unknown type: ${application.applicationType}`,
          {
            context: LOGGING_CONTEXT,
            applicationId: application.id,
          },
        )
        throw new BadRequestException()
    }

    const title =
      application.applicationType === ApplicationTypeEnum.RECALL_BANKRUPTCY
        ? `Innköllun þrotabús - ${data.fields.settlementFields.name}`
        : `Innköllun dánarbús - ${data.fields.settlementFields.name}`

    const createObj: CreateAdvertInternalDto = {
      applicationId: application.id,
      templateType:
        application.applicationType === ApplicationTypeEnum.RECALL_BANKRUPTCY
          ? AdvertTemplateType.RECALL_BANKRUPTCY
          : AdvertTemplateType.RECALL_DECEASED,
      caseId: application.caseId,
      typeId:
        application.applicationType === ApplicationTypeEnum.RECALL_BANKRUPTCY
          ? RECALL_BANKRUPTCY_ADVERT_TYPE_ID
          : RECALL_DECEASED_ADVERT_TYPE_ID,
      categoryId: RECALL_CATEGORY_ID,
      createdBy: user.name,
      createdByNationalId: user.nationalId,
      signature: {
        ...data.signature,
        date: data.signature?.date
          ? toCalendarDate(new Date(data.signature.date))
          : undefined,
      },
      title: title,
      additionalText: data.additionalText,
      divisionMeetingDate: data.fields.divisionMeetingFields?.meetingDate
        ? new Date(data.fields.divisionMeetingFields.meetingDate)
        : undefined,
      divisionMeetingLocation:
        data.fields.divisionMeetingFields?.meetingLocation,
      judgementDate: data.fields.courtAndJudgmentFields?.judgmentDate
        ? toCalendarDate(
            new Date(data.fields.courtAndJudgmentFields.judgmentDate),
          )
        : undefined,
      courtDistrictId: data.fields.courtAndJudgmentFields?.courtDistrict.id,
      communicationChannels: data.communicationChannels,
      scheduledAt: data.publishingDates.map(
        (publishingDate) => new Date(publishingDate),
      ),
      settlement: {
        liquidatorName: data.fields.settlementFields.liquidatorName,
        liquidatorLocation: data.fields.settlementFields.liquidatorLocation,
        recallRequirementStatementLocation:
          data.fields.settlementFields.recallRequirementStatementLocation,
        recallRequirementStatementType:
          data.fields.settlementFields.recallRequirementStatementType,
        name: data.fields.settlementFields.name,
        nationalId: data.fields.settlementFields.nationalId,
        address: data.fields.settlementFields.address,
        companies:
          'companies' in data.fields.settlementFields
            ? data.fields.settlementFields.companies
            : undefined,
        ...settlementOverrides,
      },
    }

    const advert = await this.advertService.createAdvert(createObj)

    await application.update({
      status: ApplicationStatusEnum.SUBMITTED,
      settlementId: advert.settlement?.id,
    })
  }
}
