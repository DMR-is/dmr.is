import { Module } from '@nestjs/common'

import { AdvertProviderModule } from '#src/modules/advert/advert.provider.module'
import { CommentProviderModule } from '#src/modules/comment/comment.provider.module'

import { CompanyService } from './company.service'
import { ICompanyService } from './company.service.interface'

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
