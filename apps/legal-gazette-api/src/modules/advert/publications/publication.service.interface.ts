import { AdvertVersionEnum } from '#src/core/enums/advert-version.enum'

import {
  AdvertPublicationDetailedDto,
  GetCombinedHTMLDto,
  GetPublicationsDto,
  GetPublicationsQueryDto,
  GetRelatedPublicationsDto,
  UpdateAdvertPublicationDto,
} from './dto/publication.dto'

export interface IPublicationService {
  createPublication(advertId: string): Promise<void>

  updatePublication(
    publicationId: string,
    body: UpdateAdvertPublicationDto,
  ): Promise<void>

  deletePublication(publicationId: string): Promise<void>

  /** Which versions a user may read is decided by CanReadPublicationGuard. */
  getPublicationById(
    publicationId: string,
  ): Promise<AdvertPublicationDetailedDto>

  getPublicationByNumberAndVersion(
    publicationNumber: string,
    version: string,
  ): Promise<AdvertPublicationDetailedDto>

  getPublications(query?: GetPublicationsQueryDto): Promise<GetPublicationsDto>

  getPublicationsCombinedHTML(
    query?: GetPublicationsQueryDto,
  ): Promise<GetCombinedHTMLDto>

  getPublishedPublicationsByAdvertId(
    advertId: string,
  ): Promise<AdvertPublicationDetailedDto[]>

  getRelatedPublications(
    publicationNumber: string,
    version: AdvertVersionEnum,
  ): Promise<GetRelatedPublicationsDto>
}

export const IPublicationService = Symbol('IPublicationService')
