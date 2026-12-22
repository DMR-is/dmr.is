import { CreateSignatureDto, UpdateSignatureDto } from './dto/signature.dto'

import { SignatureDto } from '#lg-api/models/signature.model'

export interface ISignatureService {
  updateSignature(
    id: string,
    advertId: string,
    body: UpdateSignatureDto,
  ): Promise<SignatureDto>

  createSignature(
    advertId: string,
    body: CreateSignatureDto,
  ): Promise<SignatureDto>
}

export const ISignatureService = Symbol('ISignatureService')
