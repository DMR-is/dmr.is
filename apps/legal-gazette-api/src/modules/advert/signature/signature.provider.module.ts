import { Module } from '@nestjs/common'
import { SequelizeModule } from '@nestjs/sequelize'

import { SignatureService } from './signature.service'
import { ISignatureService } from './signature.service.interface'

import { AdvertModel } from '#lg-api/models/advert.model'
import { SignatureModel } from '#lg-api/models/signature.model'

@Module({
  imports: [SequelizeModule.forFeature([SignatureModel, AdvertModel])],
  controllers: [],
  providers: [
    {
      provide: ISignatureService,
      useClass: SignatureService,
    },
  ],
  exports: [ISignatureService],
})
export class SignatureProviderModule {}
