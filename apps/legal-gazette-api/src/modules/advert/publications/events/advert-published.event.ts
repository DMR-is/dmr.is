import { AdvertDetailedDto } from '#src/models/advert.dto'
import { AdvertPublicationDto } from '#src/models/advert-publication.model'

export class AdvertPublishedEvent {
  advert!: AdvertDetailedDto
  publication!: AdvertPublicationDto
  html!: string
}
