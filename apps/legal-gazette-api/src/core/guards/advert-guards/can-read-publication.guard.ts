import {
  CanActivate,
  ExecutionContext,
  Injectable,
  NotFoundException,
} from '@nestjs/common'
import { InjectModel } from '@nestjs/sequelize'

import { type DMRUser } from '@dmr.is/island-auth-nest/dmrUser'
import { UUIDValidationPipe } from '@dmr.is/pipelines'

import { AdvertModel } from '#src/models/advert.model'
import { AdvertPublicationModel } from '#src/models/advert-publication.model'

/**
 * Decides which versions of an advert a user may read by publication id.
 * Staff and the advert's owner get any version, everyone else a published one.
 *
 * Staff are the users the admin check let in: only that check sets
 * adminUserId, so the guard must run after AuthorizationGuard. Put it on the
 * method with @UseGuards(CanReadPublicationGuard), below a controller-level
 * @UseGuards(TokenJwtAuthGuard, AuthorizationGuard).
 *
 * A version the user may not read gets the same 404 as an unknown id.
 */
@Injectable()
export class CanReadPublicationGuard implements CanActivate {
  // Guards run before pipes, so the id is checked here as the route's pipe would
  private readonly uuidPipe = new UUIDValidationPipe()

  constructor(
    @InjectModel(AdvertPublicationModel)
    private readonly publicationModel: typeof AdvertPublicationModel,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest()
    const user: DMRUser | undefined = request.user
    const publicationId: string = await this.uuidPipe.transform(
      request.params.publicationId,
    )

    const publication = await this.publicationModel.findOne({
      attributes: ['id', 'publishedAt'],
      where: { id: publicationId },
      include: [
        {
          model: AdvertModel,
          as: 'advert',
          attributes: ['id', 'createdByNationalId'],
          required: true,
        },
      ],
    })

    if (!publication) {
      throw new NotFoundException('Entity not found')
    }

    if (publication.publishedAt) {
      return true
    }

    const isStaff = !!user?.adminUserId
    const isOwner =
      !!user?.nationalId &&
      publication.advert.createdByNationalId === user.nationalId

    if (isStaff || isOwner) {
      return true
    }

    throw new NotFoundException('Entity not found')
  }
}
