import {
  BadGatewayException,
  Inject,
  Injectable,
  InternalServerErrorException,
} from '@nestjs/common'

import { type Logger, LOGGER_PROVIDER } from '@dmr.is/logging'
import {
  fetchWithTimeout,
  getApiErrorMessage,
} from '@dmr.is/utils-server/httpUtils'

import {
  GetNationalRegistryEntityDto,
  NationalRegistryEntityDto,
} from './national-registry.dto'
import { INationalRegistryService } from './national-registry.service.interface'

const LOGGING_CONTEXT = 'NationalRegistryClientService'

interface AuthResponse {
  audkenni: string
  accessToken: string
}

function isAuthResponse(data: unknown): data is AuthResponse {
  return (
    typeof data === 'object' &&
    data !== null &&
    'audkenni' in data &&
    typeof (data as AuthResponse).audkenni === 'string' &&
    'accessToken' in data &&
    typeof (data as AuthResponse).accessToken === 'string'
  )
}

const REQUIRED_ENV_VARS = [
  'NATIONAL_REGISTRY_API_LOGIN_PATH',
  'NATIONAL_REGISTRY_API_LOOKUP_PATH',
  'NATIONAL_REGISTRY_CLIENT_USER',
  'NATIONAL_REGISTRY_CLIENT_PASSWORD',
] as const

@Injectable()
export class NationalRegistryService implements INationalRegistryService {
  private login: AuthResponse | null = null
  private pendingLogin: Promise<AuthResponse> | null = null

  constructor(@Inject(LOGGER_PROVIDER) private readonly logger: Logger) {
    const missing = REQUIRED_ENV_VARS.filter((name) => !process.env[name])
    if (missing.length > 0) {
      this.logger.error(
        'National registry client is misconfigured — requests will fail until env vars are set',
        { context: LOGGING_CONTEXT, missing },
      )
    }
  }

  private assertConfigured(): void {
    const missing = REQUIRED_ENV_VARS.filter((name) => !process.env[name])
    if (missing.length > 0) {
      throw new InternalServerErrorException(
        `National registry client is not configured. Missing env vars: ${missing.join(', ')}`,
      )
    }
  }

  private parseJsonSafely<T = unknown>(
    responseText: string,
    errorContext: string,
  ): T {
    try {
      return JSON.parse(responseText)
    } catch (parseError) {
      this.logger.error(`Failed to parse ${errorContext} as JSON`, {
        context: LOGGING_CONTEXT,
        parseError:
          parseError instanceof Error ? parseError.message : String(parseError),
        responseText: responseText.substring(0, 1000),
      })
      throw new BadGatewayException(
        `Failed to parse ${errorContext}: ${parseError instanceof Error ? parseError.message : String(parseError)}`,
      )
    }
  }

  private async authenticate(): Promise<AuthResponse> {
    this.assertConfigured()

    if (this.login) {
      this.logger.info('Already authenticated with national registry', {
        context: LOGGING_CONTEXT,
      })
      return this.login
    }

    // Concurrent lookups share one login request.
    this.pendingLogin ??= this.requestLogin().finally(() => {
      this.pendingLogin = null
    })
    return this.pendingLogin
  }

  private async requestLogin(): Promise<AuthResponse> {
    this.logger.info('Authenticating with national registry', {
      context: LOGGING_CONTEXT,
    })

    try {
      const response = await fetchWithTimeout(
        `${process.env.NATIONAL_REGISTRY_API_LOGIN_PATH}`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            notandi: process.env.NATIONAL_REGISTRY_CLIENT_USER,
            lykilord: process.env.NATIONAL_REGISTRY_CLIENT_PASSWORD,
          }),
        },
      )

      const responseText = await response.text()

      this.logger.debug('National registry authentication response', {
        context: LOGGING_CONTEXT,
        status: response.status,
        statusText: response.statusText,
        contentType: response.headers.get('content-type'),
        bodyLength: responseText.length,
      })

      if (!response.ok) {
        this.logger.warn('Failed to authenticate with national registry', {
          context: LOGGING_CONTEXT,
          statusCode: response.status,
          statusText: response.statusText,
          responseBody: responseText.substring(0, 500), // Log first 500 chars
        })

        let error: unknown
        try {
          error = this.parseJsonSafely(
            responseText,
            'authentication error response',
          )
        } catch (parseError) {
          throw new BadGatewayException(
            `National registry authentication failed with status ${response.status}: ${responseText.substring(0, 200)}`,
          )
        }

        this.logger.error('National registry authentication error', {
          context: LOGGING_CONTEXT,
          error,
        })

        throw new BadGatewayException(
          `National registry authentication failed: ${getApiErrorMessage(error)}`,
        )
      }

      const data = this.parseJsonSafely<unknown>(
        responseText,
        'authentication response',
      )

      if (!isAuthResponse(data)) {
        this.logger.error('Authentication response missing required fields', {
          context: LOGGING_CONTEXT,
          hasAudkenni:
            typeof data === 'object' && data !== null && 'audkenni' in data,
          hasAccessToken:
            typeof data === 'object' && data !== null && 'accessToken' in data,
          responseKeys:
            typeof data === 'object' && data !== null ? Object.keys(data) : [],
        })
        throw new BadGatewayException(
          'National registry authentication response missing required fields',
        )
      }

      this.login = data

      this.logger.info('Successfully authenticated with national registry', {
        context: LOGGING_CONTEXT,
      })

      return data
    } catch (error) {
      this.logger.error(
        'Unexpected error during national registry authentication',
        {
          context: LOGGING_CONTEXT,
          error: error instanceof Error ? error.message : String(error),
          errorType: error?.constructor?.name,
        },
      )
      throw error
    }
  }

  /**
   * Forgets a login the registry refused. Another lookup may have logged in
   * again since `refused` was read, and that newer login must stay.
   */
  private forgetLogin(refused: AuthResponse): void {
    if (this.login === refused) {
      this.login = null
    }
  }

  async getEntityByNationalId(
    nationalId: string,
  ): Promise<GetNationalRegistryEntityDto> {
    return this.lookupEntity(nationalId, { notFoundAsNull: false })
  }

  async findEntityByNationalId(
    nationalId: string,
  ): Promise<GetNationalRegistryEntityDto> {
    return this.lookupEntity(nationalId, { notFoundAsNull: true })
  }

  /**
   * Sends one lookup with the given login. The login is passed in, not read
   * from the service, because a concurrent lookup can replace the stored one.
   */
  private async requestEntity(nationalId: string, login: AuthResponse) {
    this.logger.info('Fetching entity from national registry', {
      context: LOGGING_CONTEXT,
    })

    const response = await fetchWithTimeout(
      `${process.env.NATIONAL_REGISTRY_API_LOOKUP_PATH}`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${login.accessToken}`,
        },
        body: JSON.stringify({
          audkenni: login.audkenni,
          kennitala: nationalId,
        }),
      },
    )

    const responseText = await response.text()

    this.logger.debug('National registry entity lookup response', {
      context: LOGGING_CONTEXT,
      statusCode: response.status,
      statusText: response.statusText,
      contentType: response.headers.get('content-type'),
      bodyLength: responseText.length,
    })

    if (response.status === 401) {
      this.forgetLogin(login)
    }

    return { response, responseText }
  }

  /**
   * The one lookup both public methods run. `notFoundAsNull` is the only
   * difference: the registry answers a kennitala it does not hold with a `404`
   * and a `skilabod` body (confirmed against the live registry), and
   * `findEntityByNationalId` reports that as `{ entity: null }` rather than a
   * 502. `getEntityByNationalId` keeps the 502 its existing callers rely on.
   *
   * A stored login expires without notice, so a `401` gets one new login and
   * one more try. The second answer is final.
   */
  private async lookupEntity(
    nationalId: string,
    { notFoundAsNull }: { notFoundAsNull: boolean },
  ): Promise<GetNationalRegistryEntityDto> {
    try {
      let answer = await this.requestEntity(
        nationalId,
        await this.authenticate(),
      )

      if (answer.response.status === 401) {
        this.logger.info(
          'National registry refused the login, logging in again and retrying the lookup',
          { context: LOGGING_CONTEXT },
        )
        answer = await this.requestEntity(nationalId, await this.authenticate())
      }

      const { response, responseText } = answer

      if (!response.ok && notFoundAsNull && response.status === 404) {
        this.logger.info('National registry holds no entity for kennitala', {
          context: LOGGING_CONTEXT,
        })

        return { entity: null }
      }

      if (!response.ok) {
        this.logger.warn('Failed to fetch entity from national registry', {
          context: LOGGING_CONTEXT,
          statusCode: response.status,
          statusText: response.statusText,
          responseBody: responseText.substring(0, 500),
        })

        let error: unknown
        try {
          error = this.parseJsonSafely(
            responseText,
            'entity lookup error response',
          )
        } catch (parseError) {
          throw new BadGatewayException(
            `National registry entity lookup failed with status ${response.status}: ${responseText.substring(0, 200)}`,
          )
        }

        this.logger.error('National registry fetch entity error', {
          context: LOGGING_CONTEXT,
          error,
        })

        throw new BadGatewayException(
          `National registry entity lookup failed: ${getApiErrorMessage(error)}`,
        )
      }

      const entity = this.parseJsonSafely<NationalRegistryEntityDto | null>(
        responseText,
        'entity lookup response',
      )

      this.logger.info('Successfully fetched entity from national registry', {
        context: LOGGING_CONTEXT,
      })

      return { entity }
    } catch (error) {
      this.logger.error(
        'Unexpected error during national registry entity lookup',
        {
          context: LOGGING_CONTEXT,
          error: error instanceof Error ? error.message : String(error),
          errorType: error?.constructor?.name,
          stack: error instanceof Error ? error.stack : undefined,
        },
      )
      throw error
    }
  }
}
