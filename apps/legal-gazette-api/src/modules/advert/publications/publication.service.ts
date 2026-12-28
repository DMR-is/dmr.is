import addDays from 'date-fns/addDays'
import { Op } from 'sequelize'

import { Cache, CACHE_MANAGER } from '@nestjs/cache-manager'
import {
  BadRequestException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common'
import { EventEmitter2 } from '@nestjs/event-emitter'
import { InjectModel } from '@nestjs/sequelize'

import { Cacheable } from '@dmr.is/decorators'
import { type DMRUser } from '@dmr.is/island-auth-nest/dmrUser'
import { type Logger, LOGGER_PROVIDER } from '@dmr.is/logging'
import {
  generatePaging,
  getLimitAndOffset,
} from '@dmr.is/utils-server/serverUtils'

import { LegalGazetteEvents } from '#src/core/constants'
import { UserContext } from '#src/core/context/user/user.context'
import { AdvertVersionEnum } from '#src/core/enums/advert-version.enum'
import { StatusIdEnum } from '#src/core/enums/status.enum'
import { mapVersionToIndex } from '#src/core/utils'
import { lockAdvertRow } from '#src/core/utils/advert-lock'
import { AdvertModel } from '#src/models/advert.model'
import { AdvertPublicationModel } from '#src/models/advert-publication.model'

import {
  AdvertPublicationDetailedDto,
  GetCombinedHTMLDto,
  GetPublicationsDto,
  GetPublicationsQueryDto,
  GetRelatedPublicationsDto,
  UpdateAdvertPublicationDto,
} from './dto/publication.dto'
import { IPublicationService } from './publication.service.interface'

const LOGGING_CONTEXT = 'PublicationService'

const toDetailedDto = (
  publication: AdvertPublicationModel,
  advert: AdvertModel,
): AdvertPublicationDetailedDto => ({
  advert: {
    id: advert.id,
    title: advert.title,
    publicationNumber: advert.publicationNumber ?? undefined,
    category: { title: advert.category.title },
    type: { title: advert.type.title },
  },
  html: publication.getPublishedHtml(),
  publication: {
    id: publication.id,
    version: publication.versionLetter,
    isLegacy: !!advert.legacyId,
    publishedAt: publication.publishedAt ?? undefined,
    pdfUrl: publication.pdfUrl,
  },
})

@Injectable()
export class PublicationService implements IPublicationService {
  constructor(
    @Inject(CACHE_MANAGER) private readonly cacheManager: Cache,

    @Inject(LOGGER_PROVIDER) private readonly logger: Logger,
    @InjectModel(AdvertPublicationModel)
    readonly publicationModel: typeof AdvertPublicationModel,
    @InjectModel(AdvertModel)
    readonly advertModel: typeof AdvertModel,
    private readonly eventEmitter: EventEmitter2,
    private readonly userContext: UserContext,
  ) {}

  async getRelatedPublications(
    publicationNumber: string,
    version: AdvertVersionEnum,
  ): Promise<GetRelatedPublicationsDto> {
    const relatedPubs = await this.publicationModel.findAll({
      include: [
        {
          model: AdvertModel.scope('detailed'),
          as: 'advert',
          where: { publicationNumber },
        },
      ],
      where: {
        publishedAt: { [Op.ne]: null },
        versionNumber: { [Op.ne]: mapVersionToIndex(version) },
      },
    })

    const pubs = relatedPubs.map((pub) => pub.fromModelToPublishedDto())

    return {
      publications: pubs,
    }
  }

  async getPublicationByNumberAndVersion(
    publicationNumber: string,
    version: AdvertVersionEnum,
  ): Promise<AdvertPublicationDetailedDto> {
    const pub = await this.publicationModel.findOneOrThrow({
      where: {
        publishedAt: { [Op.ne]: null },
        versionNumber: mapVersionToIndex(version),
      },
      include: [
        {
          model: AdvertModel.scope('detailed'),
          as: 'advert',
          where: { publicationNumber },
        },
      ],
    })

    return toDetailedDto(pub, pub.advert)
  }

  async getPublishedPublicationsByAdvertId(
    advertId: string,
  ): Promise<AdvertPublicationDetailedDto[]> {
    const advert = await this.advertModel
      .withScope('listview')
      .findByPkOrThrow(advertId, {
        include: [
          {
            model: AdvertPublicationModel,
            as: 'publications',
            where: { publishedAt: { [Op.ne]: null } },
          },
        ],
      })

    return advert.publications.map((publication) =>
      toDetailedDto(publication, advert),
    )
  }

  @Cacheable({ tagBy: [0], topic: 'advert-publications-all', service: 'lg' })
  async getPublications(
    query: GetPublicationsQueryDto,
  ): Promise<GetPublicationsDto> {
    const { limit, offset } = getLimitAndOffset({
      page: query.page,
      pageSize: query.pageSize,
    })

    const publications = await this.publicationModel
      .scope({ method: ['published', query] })
      .findAndCountAll({
        limit,
        offset,
        distinct: true,
        col: 'AdvertPublicationModel.id',
      })

    const erroredRows: string[] = []
    const mapped = publications.rows.flatMap((pub) => {
      try {
        return pub.fromModelToPublishedDto()
      } catch (e) {
        erroredRows.push(pub.id)
        this.logger.error('Error mapping publication to DTO', {
          error: e,
          publicationId: pub.id,
        })
        return []
      }
    })

    const paging = generatePaging(
      publications.rows.filter((pub) => !erroredRows.includes(pub.id)),
      query.page,
      query.pageSize,
      publications.count - erroredRows.length,
    )

    return {
      publications: mapped,
      paging,
    }
  }

  async getPublicationsCombinedHTML(
    query: GetPublicationsQueryDto,
  ): Promise<GetCombinedHTMLDto> {
    const { limit, offset } = getLimitAndOffset({
      page: query.page,
      pageSize: query.pageSize,
    })

    const publications = await this.publicationModel
      .scope({ method: ['published', query] })
      .findAll({
        limit,
        offset,
      })

    const publicationsHtml = await Promise.all(
      publications.map(async (pub) => await pub.getPublishedHtml()),
    )

    return { publicationsHtml }
  }

  async createPublication(advertId: string): Promise<void> {
    const currentPublications = await this.publicationModel.findAll({
      where: { advertId },
      order: [
        ['scheduledAt', 'ASC'],
        ['publishedAt', 'ASC'],
      ],
    })

    if (currentPublications.length >= 3) {
      throw new BadRequestException('Max 3 publications allowed')
    }

    const lastestPublication =
      currentPublications[currentPublications.length - 1]
    const withTwoWeeks = addDays(lastestPublication.scheduledAt, 14)

    const newPublication = await this.publicationModel.create({
      advertId,
      scheduledAt: withTwoWeeks,
      versionNumber: currentPublications.length + 1,
    })

    if (this.userContext.user?.adminUserId) {
      await this.eventEmitter.emitAsync(LegalGazetteEvents.CREATE_PUBLICATION, {
        advertId,
        actorId: this.userContext.user.adminUserId,
        version: newPublication.versionLetter,
      })
    } else {
      this.logger.warn(
        'No user was populated in the userContext, skip emitting comment',
        {
          context: LOGGING_CONTEXT,
          advertId,
          publicationId: newPublication.id,
        },
      )
    }

    const hasSiblingsPublished = currentPublications.every(
      (pub) => pub.publishedAt !== null,
    )

    if (hasSiblingsPublished) {
      this.logger.info(
        'Published siblings exist, updating advert status to in publishing',
        {
          context: LOGGING_CONTEXT,
          advertId,
          publicationId: newPublication.id,
        },
      )
      await this.advertModel.update(
        { statusId: StatusIdEnum.IN_PUBLISHING },
        { where: { id: advertId } },
      )

      await this.eventEmitter.emitAsync(LegalGazetteEvents.STATUS_CHANGED, {
        advertId,
        actorId: this.userContext.user?.adminUserId,
        statusId: StatusIdEnum.IN_PUBLISHING,
      })
    }
  }

  async deletePublication(publicationId: string): Promise<void> {
    const publication =
      await this.publicationModel.findByPkOrThrow(publicationId)

    const siblings = await this.publicationModel.findAll({
      where: {
        advertId: publication.advertId,
        id: { [Op.ne]: publication.id },
      },
    })

    const pubCount = siblings.length + 1

    if (pubCount <= 1) {
      throw new BadRequestException('At least one publication must remain')
    }

    // Prevent deletion of published versions
    if (publication.publishedAt) {
      throw new BadRequestException('Cannot delete published versions')
    }

    this.logger.info('Force deleting advert publication', {
      context: LOGGING_CONTEXT,
      publicationId: publication.id,
      advertId: publication.advertId,
    })

    await this.publicationModel.destroy({
      where: {
        id: publication.id,
      },
      force: true,
    })

    const publications = await this.publicationModel.findAll({
      where: { advertId: publication.advertId },
      order: [
        ['scheduledAt', 'ASC'],
        ['publishedAt', 'ASC'],
      ],
    })

    // FIX M-2: Use for...of instead of forEach with async to properly await
    for (let index = 0; index < publications.length; index++) {
      this.logger.info('Reassigning version number after deletion', {
        context: LOGGING_CONTEXT,
        advertId: publication.advertId,
        publicationId: publications[index].id,
        newVersionNumber: index + 1,
      })
      await publications[index].update({ versionNumber: index + 1 })
    }

    if (this.userContext.user?.adminUserId) {
      await this.eventEmitter.emitAsync(LegalGazetteEvents.DELETE_PUBLICATION, {
        advertId: publication.advertId,
        actorId: this.userContext.user.adminUserId,
        version: publication.versionLetter,
      })
    } else {
      this.logger.warn(
        'No user was populated in the userContext, skip emitting comment',
        {
          context: LOGGING_CONTEXT,
          advertId: publication.advertId,
          publicationId: publication.id,
        },
      )
    }

    const allSiblingsPublished = publications.every(
      (pub) => pub.publishedAt !== null,
    )

    if (allSiblingsPublished) {
      this.logger.info(
        'All remaining publications are published, updating advert status to published',
        {
          context: LOGGING_CONTEXT,
          advertId: publication.advertId,
          publicationId: publication.id,
        },
      )
      await this.advertModel.update(
        { statusId: StatusIdEnum.PUBLISHED },
        { where: { id: publication.advertId } },
      )

      await this.eventEmitter.emitAsync(LegalGazetteEvents.STATUS_CHANGED, {
        advertId: publication.advertId,
        actorId: this.userContext.user?.adminUserId,
        statusId: StatusIdEnum.PUBLISHED,
      })
    }
  }

  async updatePublication(
    publicationId: string,
    body: UpdateAdvertPublicationDto,
  ): Promise<void> {
    const found = await this.publicationModel.findOneOrThrow({
      where: { id: publicationId },
    })

    // Serialise with the publishing task's re-read: lock the advert row on the
    // request transaction, then read the publication again for its current state.
    await lockAdvertRow(this.advertModel, found.advertId)
    const publication = await this.publicationModel.findOneOrThrow({
      where: { id: publicationId },
    })

    // A published publication is final: it cannot be rescheduled
    if (publication.publishedAt) {
      throw new BadRequestException(
        'Publication is already published and cannot be rescheduled',
      )
    }

    const prevDate = publication.scheduledAt.toISOString()
    const incomingDate = body.scheduledAt

    const siblings = await this.publicationModel.findAll({
      where: {
        advertId: publication.advertId,
        id: { [Op.ne]: publication.id },
      },
    })

    const pubsToValidate = [
      ...siblings.map((s) => ({
        versionNumber: s.versionNumber,
        scheduledAt: s.scheduledAt,
      })),
      { versionNumber: publication.versionNumber, scheduledAt: incomingDate },
    ]

    this.validatePublicationSchedule(
      pubsToValidate,
      publicationId,
      publication.advertId,
    )

    await publication.update({
      scheduledAt: incomingDate,
    })

    this.logger.info(
      `Advert publication updated from ${prevDate} to ${incomingDate.toISOString()}`,
      {
        context: LOGGING_CONTEXT,
        publicationId,
        advertId: publication.advertId,
        previousScheduledAt: prevDate,
        nextScheduledAt: incomingDate.toISOString(),
      },
    )
  }

  async getPublicationById(
    publicationId: string,
    user: DMRUser,
  ): Promise<AdvertPublicationDetailedDto> {
    const pub = await this.publicationModel.findByPkOrThrow(publicationId, {
      include: [{ model: AdvertModel.scope('detailed'), as: 'advert' }],
    })

    // Only the admin check sets adminUserId, so it is what identifies staff
    const canReadAnyVersion =
      !!user.adminUserId || pub.advert.createdByNationalId === user.nationalId

    if (!pub.publishedAt && !canReadAnyVersion) {
      // The same answer as findByPkOrThrow gives for an unknown id
      throw new NotFoundException('Entity not found')
    }

    return toDetailedDto(pub, pub.advert)
  }

  private validatePublicationSchedule(
    publications: { versionNumber: number; scheduledAt: Date }[],
    publicationId: string,
    advertId: string,
  ) {
    const sorted = publications.sort(
      (a, b) => a.versionNumber - b.versionNumber,
    )

    for (let i = 0; i < sorted.length - 1; i++) {
      const current = sorted[i]
      const next = sorted[i + 1]

      // structural check: versions must be sequential
      if (next.versionNumber !== current.versionNumber + 1) {
        this.logger.error('Invalid publication version structure', {
          context: LOGGING_CONTEXT,
          publicationId,
          advertId,
          versions: sorted.map((p) => p.versionNumber),
        })
        throw new BadRequestException('Invalid publication version structure')
      }

      // date ordering check
      if (current.scheduledAt >= next.scheduledAt) {
        throw new BadRequestException(
          `Version ${current.versionNumber} scheduled date must be before Version ${next.versionNumber} scheduled date`,
        )
      }
    }
  }
}
