import { ApiDtoArray } from '@dmr.is/decorators'

import { PartnerClientApplicationDto } from './partner-client-application.dto'

/** Applications, newest first, decided ones included. Small, unpaginated set. */
export class GetPartnerClientApplicationsResponseDto {
  @ApiDtoArray(PartnerClientApplicationDto)
  applications!: PartnerClientApplicationDto[]
}
