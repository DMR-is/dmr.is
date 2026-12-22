import { type DMRUser } from '@dmr.is/island-auth-nest/dmrUser'
import { ApplicationTypeEnum } from '@dmr.is/legal-gazette-schemas'

import {
  ApplicationDetailedDto,
  ApplicationDto,
} from '#lg-api/models/application.dto'

import { GetMyApplicationsQueryDto } from './dto/application.dto'
import {
  GetApplicationsDto,
  UpdateApplicationDto,
} from './dto/application-extra.dto'

export interface IApplicationService {
  getMyApplications(
    query: GetMyApplicationsQueryDto,
    user: DMRUser,
  ): Promise<GetApplicationsDto>

  createApplication(
    type: ApplicationTypeEnum,
    user: DMRUser,
  ): Promise<ApplicationDto>

  submitApplication(applicationId: string, user: DMRUser): Promise<void>

  getApplicationById(applicationId: string): Promise<ApplicationDetailedDto>

  updateApplication(
    applicationId: string,
    body: UpdateApplicationDto,
  ): Promise<ApplicationDetailedDto>

  deleteAdvertFromApplication(
    applicationId: string,
    advertId: string,
  ): Promise<void>

  deleteApplication(applicationId: string): Promise<void>
}

export const IApplicationService = Symbol('IApplicationService')
