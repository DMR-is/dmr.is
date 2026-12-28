import { type DMRUser } from '@dmr.is/island-auth-nest/dmrUser'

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

  /**
   * Users let in by the admin check and the advert's owner get any version,
   * everyone else a published one.
   */
  getPublicationById(
    publicationId: string,
    user: DMRUser,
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
