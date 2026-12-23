import { BadRequestException, Inject, Injectable } from '@nestjs/common'

import { escapeHtml } from '@dmr.is/legal-gazette-html'
import { type Logger, LOGGER_PROVIDER } from '@dmr.is/logging'
import { formatNationalId } from '@dmr.is/utils-server/formatting'
import { formatDate } from '@dmr.is/utils-server/serverUtils'
import { numberFormat } from '@dmr.is/utils-shared/format/number'

import { SYSTEM_ACTOR } from '#src/core/constants'
import { AdvertTemplateType } from '#src/models/advert.model'
import { StatusIdEnum } from '#src/models/status.model'
import { IAdvertService } from '#src/modules/advert/advert.service.interface'
import { ICommentService } from '#src/modules/comment/comment.service.interface'

import {
  CreateAdditionalAnnouncementsDto,
  RegisterCompanyFirmaskraDto,
  RegisterCompanyHlutafelagDto,
} from '../dto/external-systems.dto'
import { ICompanyService } from './company.service.interface'
import {
  formatCompanyAnnouncement as getCompanyAnnouncementMarkup,
  formatParty,
  getNextWeekdayWithLeadTime,
  WeekdayEnum,
} from './utils'

const LOGGING_CONTEXT = 'CompanyService'

@Injectable()
export class CompanyService implements ICompanyService {
  constructor(
    @Inject(LOGGER_PROVIDER) private readonly logger: Logger,
    @Inject(IAdvertService)
    private readonly advertService: IAdvertService,
    @Inject(ICommentService) private readonly commentService: ICommentService,
  ) {}

  async createAdditionalAnnouncements(
    body: CreateAdditionalAnnouncementsDto,
  ): Promise<void> {
    const pubDate = getNextWeekdayWithLeadTime(new Date(), WeekdayEnum.Tuesday)

    const allowedAnnouncementItemsTypes = [
      'A',
      'B',
      'C',
      'D',
      'E',
      'F',
      'G',
      'H',
      'J',
      'K',
      'L',
      'M',
      'N',
      'O',
      'P',
      'R',
      'S',
      'T',
    ]

    const { announcementDate } = body

    const intro = `<p>Eftirtalin hlutafélög og einkahlutafélög hafa sent hlutafélagaskrá tilkynningar í ${formatDate(announcementDate, 'MMMM yyyy')}, samanber skýringar á táknum hér fyrir neðan:</p>`

    // check if there exists any invalid announcement item types
    for (const announcement of body.announcements) {
      for (const item of announcement.announcementItems) {
        if (!allowedAnnouncementItemsTypes.includes(item)) {
          throw new BadRequestException(
            `Invalid announcement item type: ${item}. Allowed types are: ${allowedAnnouncementItemsTypes.join(', ')}`,
          )
        }
      }
    }

    const announcementsMarkup = body.announcements
      .map((an, i) =>
        getCompanyAnnouncementMarkup({
          index: i + 1,
          name: an.companyName,
          nationalId: an.companyNationalId,
          location: an.companyLocation,
          items: an.announcementItems,
        }),
      )
      .join('')

    const outro = `
    <table>
      <tbody>
        <tr>
          <td>
            A = tilkynning er varðar stjórn
          </td>
        </tr>
        <tr>
          <td>
            B = tilkynning er varðar hlutafé
          </td>
        </tr>
        <tr>
          <td>
            C = tilkynning er varðar framkvæmdastjóra
          </td>
        </tr>
        <tr>
          <td>
            D = tilkynning er varðar prókúruumboð
          </td>
        </tr>
        <tr>
          <td>
            E = tilkynning er varðar endurskoðun
          </td>
        </tr>
        <tr>
          <td>
            F = tilkynning er varðar nafn
          </td>
        </tr>
        <tr>
          <td>
            G = tilkynning er varðar heimilisfang
          </td>
        </tr>
        <tr>
          <td>
            H = tilkynning er varðar tilgang
          </td>
        </tr>
        <tr>
          <td>
            J = tilkynning er varðar afskráningu
          </td>
        </tr>
        <tr>
          <td>
            K = tilkynning er varðar firmaritun
          </td>
        </tr>
        <tr>
          <td>
            L = tilkynning er varðar viðskiptahömlur hlutabréfa
          </td>
        </tr>
        <tr>
          <td>
            M = tilkynning er varðar útibú
          </td>
        </tr>
        <tr>
          <td>
            N = tilkynning er varðar umboð
          </td>
        </tr>
        <tr>
          <td>
            O = tilkynning er varðar lausnarskyldu
          </td>
        </tr>
        <tr>
          <td>
            P = tilkynning er varðar útibússtjóra erlends hlutafélags
          </td>
        </tr>
        <tr>
          <td>
            R = breyting hlutafélags í einkahlutafélag
          </td>
        </tr>
        <tr>
          <td>
            S = breyting einkahlutafélags í hlutafélag
          </td>
        </tr>
        <tr>
          <td>
            T = tilkynning er varðar eigendur
          </td>
        </tr>
      </tbody>
    </table>
  `

    const htmlContent = `
      ${intro}
      ${announcementsMarkup}
      <br />
      ${outro}
    `

    const advert = await this.advertService.createAdvert({
      templateType: AdvertTemplateType.ADDITIONAL_ANNOUNCEMENT,
      statusId: StatusIdEnum.READY_FOR_PUBLICATION,
      title: `Aukatilkynningar hlutafélaga - ${formatDate(announcementDate, 'MMMM yyyy')}`,
      typeId: '8CF1CD80-4F20-497F-8992-B32424AB82D4',
      categoryId: 'c2430ac0-a18f-4363-be88-b6de46b857b9',
      createdBy: body.responsibleParty.name,
      createdByNationalId: body.responsibleParty.nationalId,
      content: htmlContent,
      signature: {
        name: body.responsibleParty.signature.name,
        date: body.responsibleParty.signature.date,
        location: body.responsibleParty.signature.location,
        onBehalfOf: body.responsibleParty.signature.onBehalfOf,
      },
      scheduledAt: [pubDate],
      caption: `${formatDate(announcementDate, 'MMMM yyyy')}`,
      isFromExternalSystem: true,
      feeQuantity: body.announcements.length,
    })

    await this.commentService.createStatusUpdateComment(advert.id, {
      actorId: SYSTEM_ACTOR.id,
      receiverId: StatusIdEnum.READY_FOR_PUBLICATION,
    })

    const totalCompanies = body.announcements.length

    this.logger.info(
      `Successfully created advert for additional announcement for ${totalCompanies} companies`,
      {
        advertId: advert.id,
        totalCompanies,
        context: LOGGING_CONTEXT,
      },
    )
  }

  async registerCompanyFirmaskra(
    body: RegisterCompanyFirmaskraDto,
  ): Promise<void> {
    const pubDate = getNextWeekdayWithLeadTime(new Date(), WeekdayEnum.Tuesday)

    const creators = body.creators.map((c) => formatParty(c)).join(', ')
    const procurators = body.procurationHolders
      ? body.procurationHolders.map((ph) => formatParty(ph)).join(', ')
      : ''
    const additionalProperties = body.additionalProperties
      ? body.additionalProperties.map((ap) => ({
          key: ap.key,
          value: formatParty(ap.value),
        }))
      : []

    const htmlContent = `
      <table>
        <tbody>
          <tr>
            <td>
              <i>Nafn</i>
              ${escapeHtml(body.name)}
            </td>
          </tr>
          <tr>
            <td>
              <i>Kt.: </i>
              ${escapeHtml(body.nationalId)}
            </td>
          </tr>
          <tr>
            <td>
              <i>Dagsetning samþykkta: </i>
              ${formatDate(body.approvedDate, 'dd. MMMM yyyy')}
            </td>
          </tr>
          <tr>
            <td>
              <i>Heimilisfang: </i>
              ${escapeHtml(body.registeredAddress)}
            </td>
          </tr>
          <tr>
            <td>
              <i>Eigendur: </i>
              ${escapeHtml(creators)}
            </td>
          </tr>
          <tr>
            <td>
              <i>Tilgangur</i>
              ${escapeHtml(body.purpose)}
            </td>
          </tr>
          <tr>
            <td>
              <i>Skattaðlid: </i>
              ${escapeHtml(body.taxMembership)}
            </td>
          </tr>
          <tr>
            <td>
              <i>Firmaritun: </i>
              ${escapeHtml(body.firmWriting)}
            </td>
          </tr>
          <tr>
            <td>
              <i>Prókúruumboð: </i>
              ${escapeHtml(procurators)}
            </td>
          </tr>
          ${additionalProperties
            .map(
              ({ key, value }) => `
              <tr>
                <td>
                  <i>${escapeHtml(key)}: </i>
                  ${escapeHtml(value)}
                </td>
              </tr>
            `,
            )
            .join('')}
        </tbody>
      </table>
    `

    const advert = await this.advertService.createAdvert({
      statusId: StatusIdEnum.READY_FOR_PUBLICATION,
      title: `Fyrirtækjaskrá - nýskráning`,
      typeId: 'B390117B-A39A-4292-AE59-91295190F57D',
      categoryId: '6FB035BF-028D-4BFA-937F-32A7AA592F16',
      createdBy: body.responsibleParty.name,
      createdByNationalId: body.responsibleParty.nationalId,
      caption: body.name,
      content: htmlContent,
      signature: {
        name: body.responsibleParty.signature.name,
        date: body.responsibleParty.signature.date,
        location: body.responsibleParty.signature.location,
        onBehalfOf: body.responsibleParty.signature.onBehalfOf,
      },
      scheduledAt: [pubDate],
      isFromExternalSystem: true,
    })

    await this.commentService.createStatusUpdateComment(advert.id, {
      actorId: SYSTEM_ACTOR.id,
      receiverId: StatusIdEnum.READY_FOR_PUBLICATION,
    })

    this.logger.info(
      `Successfully created advert for new firmaskra ${body.name}`,
      {
        name: body.name,
        advertId: advert.id,
        context: LOGGING_CONTEXT,
      },
    )
  }

  async registerCompanyHlutafelag(
    body: RegisterCompanyHlutafelagDto,
  ): Promise<void> {
    const pubDate = getNextWeekdayWithLeadTime(new Date(), WeekdayEnum.Tuesday)

    const creators = body.creators.map((c) => formatParty(c)).join(', ')
    const boardMembers = body.board.members
      .map((m) => formatParty(m))
      .join(', ')

    const executiveBoardMembers =
      body.board.executiveBoardMembers?.map((m) => formatParty(m)).join(', ') ??
      ''

    const htmlContent = `
      <table>
        <tbody>
          <tr>
            <td>
              <i>Félagið heitir: </i>
              ${escapeHtml(body.name)}
            </td>
          </tr>
          <tr>
            <td>
              <i>Kt.: </i>
              ${escapeHtml(formatNationalId(body.nationalId))}
            </td>
          </tr>
          <tr>
            <td>
              <i>Heimili og varnarþing: </i>
              ${escapeHtml(body.registeredAddress)}
            </td>
          </tr>
          <tr>
            <td>
              <i>Dagsetning samþykkta er: </i>
              ${formatDate(body.approvedDate, 'dd. MMMM yyyy')}
            </td>
          </tr>
          <tr>
            <td>
              <i>Stofnendur: </i>
              ${escapeHtml(creators)}
            </td>
          </tr>
          <tr>
            <td>
              <i>Stjórn félagsins skipa skv. fundi dags: </i>
              ${formatDate(body.board.appointedDate, 'dd. MMMM yyyy')}
            </td>
          </tr>
          <tr>
            <td>
              ${escapeHtml(boardMembers)}
            </td>
          </tr>
          <tr>
            <td>
              <i>Firmað ritar: </i>
              ${escapeHtml(body.signature)}
            </td>
          </tr>
          ${
            executiveBoardMembers.length > 0
              ? `<tr>
              <td>
                <i>Framkvæmdarstjórn</i>
                ${escapeHtml(executiveBoardMembers)}
              </td>
            </tr>`
              : ''
          }
          <tr>
            <td>
              <i>Prókúruumboð: </i>
              ${escapeHtml(body.procurationHolders?.map((ph) => formatParty(ph)).join(', '))}
            </td>
          </tr>
          <tr>
            <td>
              <i>Skoðunarmaður/endurskoðandi: </i>
              ${escapeHtml(body.auditors.map((a) => formatParty(a)).join(', '))}
            </td>
          </tr>
          <tr>
            <td>
              <i>Hlutafé kr.: </i>
              ${numberFormat(body.capital)}
            </td>
          </tr>
          <tr>
            <td>
              <i>Tilgangur: </i>
              ${escapeHtml(body.purpose)}
            </td>
          </tr>
          <tr>
            <td>
              <i>Hömlur á meðferð hlutabréfa: </i>
              ${body.benefits ? 'Já' : 'Nei'}
            </td>
          </tr>
          <tr>
            <td>
              <i>Lausnarskylda á hlutabréfum: </i>
              ${body.liquidationObligation ? 'Já' : 'Nei'}
            </td>
          </tr>
        </tbody>
      </table>
    `

    const advert = await this.advertService.createAdvert({
      statusId: StatusIdEnum.READY_FOR_PUBLICATION,
      title: `Hlutafélagaskrá - nýskráning`,
      typeId: '4E8DEC71-5270-49D8-BB67-B9A2CA5BEEAC',
      categoryId: 'C2430AC0-A18F-4363-BE88-B6DE46B857B9',
      createdBy: body.responsibleParty.name,
      createdByNationalId: body.responsibleParty.nationalId,
      caption: body.name,
      content: htmlContent,
      signature: {
        name: body.responsibleParty.signature.name,
        date: body.responsibleParty.signature.date,
        location: body.responsibleParty.signature.location,
        onBehalfOf: body.responsibleParty.signature.onBehalfOf,
      },
      scheduledAt: [pubDate],
      isFromExternalSystem: true,
      externalId: body.responsibleParty.externalId,
    })

    await this.commentService.createStatusUpdateComment(advert.id, {
      actorId: SYSTEM_ACTOR.id,
      receiverId: StatusIdEnum.READY_FOR_PUBLICATION,
    })

    this.logger.info(
      `Successfully created advert for new company ${body.name}`,
      {
        name: body.name,
        advertId: advert.id,
        context: LOGGING_CONTEXT,
      },
    )
  }
}
