import { Module } from '@nestjs/common'

import { CompanyService } from './company.service'
import { ICompanyService } from './company.service.interface'

import { AdvertProviderModule } from '#lg-api/modules/advert/advert.provider.module'
import { CommentProviderModule } from '#lg-api/modules/comment/comment.provider.module'

@Module({
  imports: [AdvertProviderModule, CommentProviderModule],
  controllers: [],
  providers: [
    {
      provide: ICompanyService,
      useClass: CompanyService,
    },
  ],
  exports: [ICompanyService],
})
export class CompanyProviderModule {}
