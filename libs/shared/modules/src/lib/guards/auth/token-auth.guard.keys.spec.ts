import { generateKeyPairSync } from 'crypto'
import * as jwt from 'jsonwebtoken'
import jwksRsa from 'jwks-rsa'

import { type ExecutionContext } from '@nestjs/common'

import { type Logger } from '@dmr.is/logging'

import { TokenJwtAuthGuard } from './token-auth.guard'

const mockGetSigningKeys = jest.fn()

jest.mock('jwks-rsa', () => ({
  __esModule: true,
  ...jest.requireActual('jwks-rsa'),
  default: jest.fn(),
}))

describe('TokenJwtAuthGuard key set', () => {
  it('is fetched from the identity server once for all guards', async () => {
    process.env.IDENTITY_SERVER_DOMAIN = 'ids.example.is'
    const { publicKey, privateKey } = generateKeyPairSync('rsa', {
      modulusLength: 2048,
      publicKeyEncoding: { type: 'spki', format: 'pem' },
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    })
    mockGetSigningKeys.mockResolvedValue([
      { kid: 'kid-1', getPublicKey: () => publicKey },
    ])
    jest
      .mocked(jwksRsa)
      .mockReturnValue({ getSigningKeys: mockGetSigningKeys } as never)
    const token = jwt.sign({ sub: 'user-1' }, privateKey, {
      algorithm: 'RS256',
      issuer: 'https://ids.example.is',
      keyid: 'kid-1',
    })
    const context = {
      switchToHttp: () => ({
        getRequest: () => ({ headers: { authorization: `Bearer ${token}` } }),
      }),
    } as unknown as ExecutionContext
    const logger = { debug: jest.fn(), info: jest.fn() } as unknown as Logger

    await new TokenJwtAuthGuard(logger).canActivate(context)
    await new TokenJwtAuthGuard(logger).canActivate(context)

    expect(jwksRsa).toHaveBeenCalledWith({
      jwksUri: 'https://ids.example.is/.well-known/openid-configuration/jwks',
    })
    expect(mockGetSigningKeys).toHaveBeenCalledTimes(1)
  })
})
