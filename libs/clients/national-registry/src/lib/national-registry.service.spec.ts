import {
  BadGatewayException,
  InternalServerErrorException,
} from '@nestjs/common'
import { Test, TestingModule } from '@nestjs/testing'

import { LOGGER_PROVIDER } from '@dmr.is/logging'
import { fetchWithTimeout } from '@dmr.is/utils-server/httpUtils'

import { NationalRegistryService } from './national-registry.service'
jest.mock('@dmr.is/utils-server/httpUtils', () => ({
  ...jest.requireActual('@dmr.is/utils-server/httpUtils'),
  fetchWithTimeout: jest.fn(),
}))
const mockFetchWithTimeout = fetchWithTimeout as jest.MockedFunction<
  typeof fetchWithTimeout
>
describe('NationalRegistryService', () => {
  let service: NationalRegistryService
  let mockLogger: Record<string, jest.Mock>
  const mockEnv = {
    NATIONAL_REGISTRY_API_LOGIN_PATH: 'https://api.example.com/login',
    NATIONAL_REGISTRY_API_LOOKUP_PATH: 'https://api.example.com/lookup',
    NATIONAL_REGISTRY_CLIENT_USER: 'test-user',
    NATIONAL_REGISTRY_CLIENT_PASSWORD: 'test-password',
  }
  beforeEach(async () => {
    // Set environment variables
    Object.assign(process.env, mockEnv)
    mockLogger = {
      debug: jest.fn(),
      info: jest.fn(),
      warn: jest.fn(),
      error: jest.fn(),
    }
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        NationalRegistryService,
        {
          provide: LOGGER_PROVIDER,
          useValue: mockLogger,
        },
      ],
    }).compile()
    service = module.get<NationalRegistryService>(NationalRegistryService)
    mockFetchWithTimeout.mockClear()
  })
  afterEach(() => {
    jest.clearAllMocks()
  })
  describe('constructor', () => {
    const compileService = async () => {
      const testModule = await Test.createTestingModule({
        providers: [
          NationalRegistryService,
          { provide: LOGGER_PROVIDER, useValue: mockLogger },
        ],
      }).compile()
      return testModule.get<NationalRegistryService>(NationalRegistryService)
    }

    it.each([
      'NATIONAL_REGISTRY_CLIENT_USER',
      'NATIONAL_REGISTRY_CLIENT_PASSWORD',
      'NATIONAL_REGISTRY_API_LOGIN_PATH',
      'NATIONAL_REGISTRY_API_LOOKUP_PATH',
    ] as const)(
      'logs a misconfiguration error when %s is missing but does not throw at boot',
      async (envVar) => {
        const original = process.env[envVar]
        delete process.env[envVar]

        const built = await compileService()

        expect(built).toBeDefined()
        expect(mockLogger.error).toHaveBeenCalledWith(
          'National registry client is misconfigured — requests will fail until env vars are set',
          expect.objectContaining({
            context: 'NationalRegistryClientService',
            missing: expect.arrayContaining([envVar]),
          }),
        )
        process.env[envVar] = original
      },
    )

    it.each([
      'NATIONAL_REGISTRY_CLIENT_USER',
      'NATIONAL_REGISTRY_CLIENT_PASSWORD',
      'NATIONAL_REGISTRY_API_LOGIN_PATH',
      'NATIONAL_REGISTRY_API_LOOKUP_PATH',
    ] as const)(
      'throws InternalServerErrorException from getEntityByNationalId when %s is missing',
      async (envVar) => {
        const original = process.env[envVar]
        delete process.env[envVar]

        const built = await compileService()
        await expect(built.getEntityByNationalId('1234567890')).rejects.toThrow(
          InternalServerErrorException,
        )

        process.env[envVar] = original
      },
    )
  })
  describe('authenticate', () => {
    it('should authenticate successfully and cache credentials', async () => {
      mockFetchWithTimeout
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          text: jest.fn().mockResolvedValue(
            JSON.stringify({
              audkenni: 'auth-123',
              accessToken: 'token-456',
            }),
          ),
          headers: { get: () => 'application/json' },
        } as unknown as Response)
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          text: jest.fn().mockResolvedValue(
            JSON.stringify({
              stada: '1',
              kennitala: '1234567890',
              nafn: 'Test Entity',
              loghHusk: 'Test Legal Address',
              heimili: 'Test Address',
              postaritun: '101 Reykjavík',
              sveitarfelag: 'Reykjavík',
              svfNr: '0000',
              kynkodi: 1,
            }),
          ),
          headers: { get: () => 'application/json' },
        } as unknown as Response)
      await service.getEntityByNationalId('1234567890')
      // Should authenticate on first call
      expect(mockFetchWithTimeout).toHaveBeenCalledTimes(2)
      expect(mockLogger.info).toHaveBeenCalledWith(
        'Authenticating with national registry',
        { context: 'NationalRegistryClientService' },
      )
      // Mock second entity lookup
      mockFetchWithTimeout.mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: jest.fn().mockResolvedValue(
          JSON.stringify({
            stada: '1',
            kennitala: '0987654321',
            nafn: 'Another Entity',
            loghHusk: 'Another Legal Address',
            heimili: 'Another Address',
            postaritun: '200 Kópavogur',
            sveitarfelag: 'Kópavogur',
            svfNr: '1000',
            kynkodi: 2,
          }),
        ),
        headers: { get: () => 'application/json' },
      } as unknown as Response)
      // Second call should use cached credentials
      await service.getEntityByNationalId('0987654321')
      expect(mockFetchWithTimeout).toHaveBeenCalledTimes(3) // Only 1 more call (no re-auth)
      expect(mockLogger.info).toHaveBeenCalledWith(
        'Already authenticated with national registry',
        { context: 'NationalRegistryClientService' },
      )
    })
    it('should throw BadGatewayException on authentication failure', async () => {
      mockFetchWithTimeout.mockResolvedValueOnce({
        ok: false,
        status: 401,
        statusText: 'Unauthorized',
        text: jest.fn().mockResolvedValue(
          JSON.stringify({
            type: 'auth-error',
            title: 'Authentication failed',
            status: 401,
            detail: 'Invalid credentials',
          }),
        ),
        headers: { get: () => 'application/json' },
      } as unknown as Response)
      await expect(service.getEntityByNationalId('1234567890')).rejects.toThrow(
        BadGatewayException,
      )
      expect(mockLogger.error).toHaveBeenCalledWith(
        'National registry authentication error',
        expect.objectContaining({ context: 'NationalRegistryClientService' }),
      )
    })
    it('should throw BadGatewayException on authentication JSON parse failure', async () => {
      mockFetchWithTimeout.mockResolvedValueOnce({
        ok: false,
        status: 500,
        statusText: 'Internal Server Error',
        text: jest.fn().mockResolvedValue('Not JSON response'),
        headers: { get: () => 'text/html' },
      } as unknown as Response)
      await expect(service.getEntityByNationalId('1234567890')).rejects.toThrow(
        BadGatewayException,
      )
      expect(mockLogger.error).toHaveBeenCalledWith(
        'Failed to parse authentication error response as JSON',
        expect.objectContaining({ context: 'NationalRegistryClientService' }),
      )
    })
    it('should throw BadGatewayException if authentication response missing required fields', async () => {
      mockFetchWithTimeout.mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: jest
          .fn()
          .mockResolvedValue(JSON.stringify({ audkenni: 'auth-123' })), // Missing accessToken
        headers: { get: () => 'application/json' },
      } as unknown as Response)
      await expect(service.getEntityByNationalId('1234567890')).rejects.toThrow(
        BadGatewayException,
      )
      expect(mockLogger.error).toHaveBeenCalledWith(
        'Authentication response missing required fields',
        expect.objectContaining({ context: 'NationalRegistryClientService' }),
      )
    })
  })
  describe('getEntityByNationalId', () => {
    beforeEach(() => {
      // Mock successful authentication
      mockFetchWithTimeout.mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: jest
          .fn()
          .mockResolvedValue(
            JSON.stringify({ audkenni: 'auth-123', accessToken: 'token-456' }),
          ),
        headers: { get: () => 'application/json' },
      } as unknown as Response)
    })
    it('should fetch entity successfully', async () => {
      const mockEntity = {
        stada: '1',
        kennitala: '1234567890',
        nafn: 'Test Entity',
        loghHusk: 'Test Legal Address',
        heimili: 'Test Address',
        postaritun: '101 Reykjavík',
        sveitarfelag: 'Reykjavík',
        svfNr: '0000',
        kynkodi: 1,
      }
      mockFetchWithTimeout.mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: jest.fn().mockResolvedValue(JSON.stringify(mockEntity)),
        headers: { get: () => 'application/json' },
      } as unknown as Response)
      const result = await service.getEntityByNationalId('1234567890')
      expect(result).toEqual({ entity: mockEntity })
      expect(mockLogger.info).toHaveBeenCalledWith(
        'Successfully fetched entity from national registry',
        { context: 'NationalRegistryClientService' },
      )
    })
    it('should throw BadGatewayException on entity lookup failure', async () => {
      mockFetchWithTimeout.mockResolvedValueOnce({
        ok: false,
        status: 404,
        statusText: 'Not Found',
        text: jest.fn().mockResolvedValue(
          JSON.stringify({
            type: 'not-found',
            title: 'Entity not found',
            status: 404,
            detail: 'No entity with that kennitala',
          }),
        ),
        headers: { get: () => 'application/json' },
      } as unknown as Response)
      await expect(service.getEntityByNationalId('9999999999')).rejects.toThrow(
        BadGatewayException,
      )
      expect(mockLogger.error).toHaveBeenCalledWith(
        'National registry fetch entity error',
        expect.objectContaining({ context: 'NationalRegistryClientService' }),
      )
    })
    // What the live registry sends for a kennitala it does not hold: a 404
    // with a `skilabod` body.
    const registryNotFound = () =>
      ({
        ok: false,
        status: 404,
        statusText: 'Not Found',
        text: jest
          .fn()
          .mockResolvedValue(
            JSON.stringify({ skilabod: 'Kennitala fannst ekki' }),
          ),
        headers: { get: () => 'application/json' },
      }) as unknown as Response

    it('findEntityByNationalId answers a registry 404 with a null entity', async () => {
      mockFetchWithTimeout.mockResolvedValueOnce(registryNotFound())

      await expect(
        service.findEntityByNationalId('9999999999'),
      ).resolves.toEqual({ entity: null })
      expect(mockLogger.error).not.toHaveBeenCalled()
    })

    it('getEntityByNationalId still treats that 404 as a failure', async () => {
      mockFetchWithTimeout.mockResolvedValueOnce(registryNotFound())

      await expect(service.getEntityByNationalId('9999999999')).rejects.toThrow(
        BadGatewayException,
      )
    })

    it('findEntityByNationalId still throws BadGatewayException for any other failure', async () => {
      mockFetchWithTimeout.mockResolvedValueOnce({
        ok: false,
        status: 500,
        statusText: 'Internal Server Error',
        text: jest.fn().mockResolvedValue('boom'),
        headers: { get: () => 'text/plain' },
      } as unknown as Response)

      await expect(
        service.findEntityByNationalId('9999999999'),
      ).rejects.toThrow(BadGatewayException)
    })

    it('should throw BadGatewayException on entity lookup JSON parse failure', async () => {
      mockFetchWithTimeout.mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: jest.fn().mockResolvedValue('Not valid JSON'),
        headers: { get: () => 'text/html' },
      } as unknown as Response)
      await expect(service.getEntityByNationalId('1234567890')).rejects.toThrow(
        BadGatewayException,
      )
      expect(mockLogger.error).toHaveBeenCalledWith(
        'Failed to parse entity lookup response as JSON',
        expect.objectContaining({ context: 'NationalRegistryClientService' }),
      )
    })
    it('should log debug information for responses', async () => {
      const mockEntity = {
        stada: '1',
        kennitala: '1234567890',
        nafn: 'Test Entity',
        loghHusk: 'Test Legal Address',
        heimili: 'Test Address',
        postaritun: '101 Reykjavík',
        sveitarfelag: 'Reykjavík',
        svfNr: '0000',
        kynkodi: 1,
      }
      mockFetchWithTimeout.mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: jest.fn().mockResolvedValue(JSON.stringify(mockEntity)),
        headers: { get: () => 'application/json' },
      } as unknown as Response)
      await service.getEntityByNationalId('1234567890')
      expect(mockLogger.debug).toHaveBeenCalledWith(
        'National registry entity lookup response',
        expect.objectContaining({
          context: 'NationalRegistryClientService',
          statusCode: 200,
          contentType: 'application/json',
        }),
      )
    })
    it('should handle network errors gracefully', async () => {
      mockFetchWithTimeout.mockRejectedValueOnce(
        new Error('Network connection failed'),
      )
      await expect(service.getEntityByNationalId('1234567890')).rejects.toThrow(
        'Network connection failed',
      )
      expect(mockLogger.error).toHaveBeenCalledWith(
        'Unexpected error during national registry entity lookup',
        expect.objectContaining({
          context: 'NationalRegistryClientService',
          error: 'Network connection failed',
        }),
      )
    })
  })
  describe('when the registry refuses the stored login', () => {
    const entity = { kennitala: '1234567890', nafn: 'Test Entity' }

    const answer = (status: number, body: unknown) =>
      ({
        ok: status >= 200 && status < 300,
        status,
        statusText: `Status ${status}`,
        text: async () =>
          typeof body === 'string' ? body : JSON.stringify(body),
        headers: { get: () => null },
      }) as unknown as Response

    type Lookup = { token: string; audkenni: string }
    let logins: number
    let lookups: Array<Lookup>
    let answerLogin: () => Response | Promise<Response>
    let answerLookup: (lookup: Lookup) => Response | Promise<Response>

    // Login number N hands out `token-N` and `auth-N`. By default the registry
    // accepts every login except the first, which has expired.
    beforeEach(() => {
      logins = 0
      lookups = []
      answerLogin = () =>
        answer(200, {
          audkenni: `auth-${logins}`,
          accessToken: `token-${logins}`,
        })
      answerLookup = ({ token }) =>
        token === 'Bearer token-1'
          ? answer(401, 'Expired')
          : answer(200, entity)

      mockFetchWithTimeout.mockReset()
      mockFetchWithTimeout.mockImplementation(async (url, options) => {
        if (url === mockEnv.NATIONAL_REGISTRY_API_LOGIN_PATH) {
          logins += 1
          return answerLogin()
        }
        const lookup = {
          token: (options?.headers as Record<string, string>).Authorization,
          audkenni: JSON.parse(options?.body as string).audkenni,
        }
        lookups.push(lookup)
        return answerLookup(lookup)
      })
    })

    afterEach(() => {
      mockFetchWithTimeout.mockReset()
    })

    it.each([
      ['plain text', 'Expired'],
      ['JSON', { title: 'Unauthorized' }],
    ])(
      'logs in again and repeats the lookup once when the 401 body is %s',
      async (_, body) => {
        answerLookup = ({ token }) =>
          token === 'Bearer token-1' ? answer(401, body) : answer(200, entity)

        await expect(
          service.getEntityByNationalId('1234567890'),
        ).resolves.toEqual({ entity })

        expect(logins).toBe(2)
        expect(lookups).toEqual([
          { token: 'Bearer token-1', audkenni: 'auth-1' },
          { token: 'Bearer token-2', audkenni: 'auth-2' },
        ])
        expect(mockLogger.error).not.toHaveBeenCalled()
      },
    )

    it('should reset the login and throw BadGatewayException on a second 401 error', async () => {
      answerLookup = ({ token }) =>
        token === 'Bearer token-3'
          ? answer(200, entity)
          : answer(401, 'Invalid token')

      await expect(service.getEntityByNationalId('1234567890')).rejects.toThrow(
        new BadGatewayException(
          'National registry entity lookup failed with status 401: Invalid token',
        ),
      )
      expect(logins).toBe(2)
      expect(lookups).toHaveLength(2)

      await expect(
        service.getEntityByNationalId('1234567890'),
      ).resolves.toEqual({ entity })
      expect(logins).toBe(3)
      expect(lookups).toHaveLength(3)
    })

    it('gives the message from a second 401 with a JSON body, and the next lookup logs in again', async () => {
      answerLookup = ({ token }) =>
        token === 'Bearer token-3'
          ? answer(200, entity)
          : answer(401, { title: 'Unauthorized' })

      await expect(service.getEntityByNationalId('1234567890')).rejects.toThrow(
        new BadGatewayException(
          'National registry entity lookup failed: Unauthorized',
        ),
      )
      expect(lookups).toHaveLength(2)

      await expect(
        service.getEntityByNationalId('1234567890'),
      ).resolves.toEqual({ entity })
      expect(logins).toBe(3)
    })

    it('lets two lookups refused at the same moment share one new login', async () => {
      // Store the login first, so that both lookups start with the same one.
      answerLookup = () => answer(200, entity)
      await service.getEntityByNationalId('1234567890')
      answerLookup = ({ token }) =>
        token === 'Bearer token-1'
          ? answer(401, 'Expired')
          : answer(200, entity)

      await expect(
        Promise.all([
          service.getEntityByNationalId('1234567890'),
          service.getEntityByNationalId('1234567890'),
        ]),
      ).resolves.toEqual([{ entity }, { entity }])

      expect(logins).toBe(2)
      expect(lookups.map(({ token }) => token)).toEqual([
        'Bearer token-1',
        'Bearer token-1',
        'Bearer token-1',
        'Bearer token-2',
        'Bearer token-2',
      ])
      expect(mockLogger.error).not.toHaveBeenCalled()
    })

    it('keeps the new login when a late 401 refuses the old one', async () => {
      answerLookup = () => answer(200, entity)
      await service.getEntityByNationalId('1234567890')

      // The first lookup's 401 is held back until the second has logged in again.
      let sendLate401: (response: Response) => void = () => undefined
      const late401 = new Promise<Response>((resolve) => {
        sendLate401 = resolve
      })
      answerLookup = () => late401
      const lateLookup = service.getEntityByNationalId('1234567890')
      await new Promise(setImmediate)

      answerLookup = ({ token }) =>
        token === 'Bearer token-1'
          ? answer(401, 'Expired')
          : answer(200, entity)
      await service.getEntityByNationalId('1234567890')
      expect(logins).toBe(2)

      sendLate401(answer(401, 'Expired'))
      await expect(lateLookup).resolves.toEqual({ entity })

      expect(logins).toBe(2)
      expect(lookups).toHaveLength(5)
      expect(lookups[4]).toEqual({
        token: 'Bearer token-2',
        audkenni: 'auth-2',
      })
    })

    it('handles a 404 after the new login like any other 404', async () => {
      const notFoundAfterLogin = ({ token }: Lookup) =>
        token === 'Bearer token-1'
          ? answer(401, 'Expired')
          : answer(404, { skilabod: 'Kennitala fannst ekki' })

      answerLookup = notFoundAfterLogin
      await expect(
        service.findEntityByNationalId('9999999999'),
      ).resolves.toEqual({ entity: null })
      expect(lookups).toHaveLength(2)

      await expect(service.getEntityByNationalId('9999999999')).rejects.toThrow(
        BadGatewayException,
      )
    })

    it.each([403, 404, 500, 503])(
      'does not log in again or repeat the lookup after a %i',
      async (status) => {
        answerLookup = () => answer(status, 'No')

        await expect(
          service.getEntityByNationalId('1234567890'),
        ).rejects.toThrow(BadGatewayException)

        expect(logins).toBe(1)
        expect(lookups).toHaveLength(1)
      },
    )

    it('does not log in again or repeat the lookup after a timeout', async () => {
      answerLookup = () => Promise.reject(new Error('Timed out'))

      await expect(service.getEntityByNationalId('1234567890')).rejects.toThrow(
        'Timed out',
      )

      expect(logins).toBe(1)
      expect(lookups).toHaveLength(1)
    })

    it('gives the login error when the new login fails, without another try', async () => {
      answerLogin = () =>
        logins === 1
          ? answer(200, { audkenni: 'auth-1', accessToken: 'token-1' })
          : answer(403, 'Login refused')

      await expect(service.getEntityByNationalId('1234567890')).rejects.toThrow(
        'National registry authentication failed with status 403: Login refused',
      )

      expect(logins).toBe(2)
      expect(lookups).toHaveLength(1)
    })
  })
  describe('parseJsonSafely', () => {
    it('should parse valid JSON successfully', async () => {
      const mockEntity = {
        stada: '1',
        kennitala: '1234567890',
        nafn: 'Test Entity',
        loghHusk: 'Test Legal Address',
        heimili: 'Test Address',
        postaritun: '101 Reykjavík',
        sveitarfelag: 'Reykjavík',
        svfNr: '0000',
        kynkodi: 1,
      }
      mockFetchWithTimeout
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          text: jest.fn().mockResolvedValue(
            JSON.stringify({
              audkenni: 'auth-123',
              accessToken: 'token-456',
            }),
          ),
          headers: { get: () => 'application/json' },
        } as unknown as Response)
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          text: jest.fn().mockResolvedValue(JSON.stringify(mockEntity)),
          headers: { get: () => 'application/json' },
        } as unknown as Response)
      const result = await service.getEntityByNationalId('1234567890')
      expect(result.entity).toEqual(mockEntity)
    })
    it('should throw BadGatewayException and log details on invalid JSON', async () => {
      mockFetchWithTimeout
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          text: jest.fn().mockResolvedValue(
            JSON.stringify({
              audkenni: 'auth-123',
              accessToken: 'token-456',
            }),
          ),
          headers: { get: () => 'application/json' },
        } as unknown as Response)
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          text: jest.fn().mockResolvedValue('{ invalid json'),
          headers: { get: () => 'application/json' },
        } as unknown as Response)
      await expect(service.getEntityByNationalId('1234567890')).rejects.toThrow(
        BadGatewayException,
      )
      expect(mockLogger.error).toHaveBeenCalledWith(
        'Failed to parse entity lookup response as JSON',
        expect.objectContaining({
          context: 'NationalRegistryClientService',
          parseError: expect.any(String),
          responseText: expect.any(String),
        }),
      )
    })
  })
})
