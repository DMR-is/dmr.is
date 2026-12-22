import { AdvertDetailedDto } from '#lg-api/models/advert.dto'
import { AdvertPublicationDto } from '#lg-api/models/advert-publication.model'

export class AdvertPublishedEvent {
  advert!: AdvertDetailedDto
  publication!: AdvertPublicationDto
  html!: string
}
