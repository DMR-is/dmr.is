import { ApiProperty, PickType } from '@nestjs/swagger'

import { NationalRegistryEntityDto } from '@dmr.is/clients-national-registry'

/** The registry fields that the Legal Gazette forms fill in. */
export class LGNationalRegistryEntityDto extends PickType(
  NationalRegistryEntityDto,
  ['kennitala', 'nafn', 'heimili', 'postaritun', 'sveitarfelag'] as const,
) {
  static fromEntity(
    entity: NationalRegistryEntityDto,
  ): LGNationalRegistryEntityDto {
    return {
      kennitala: entity.kennitala,
      nafn: entity.nafn,
      heimili: entity.heimili,
      postaritun: entity.postaritun,
      sveitarfelag: entity.sveitarfelag,
    }
  }
}

export class GetLGNationalRegistryEntityDto {
  @ApiProperty({ type: LGNationalRegistryEntityDto, nullable: true })
  entity!: LGNationalRegistryEntityDto | null
}
