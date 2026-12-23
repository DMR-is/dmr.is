import type { Client } from '#src/gen/fetch/client/index'
import { createClient, createConfig } from '#src/gen/fetch/client/index'

export const getBaseUrl = () => process.env.DOE_API_BASE_PATH as string

export const getDoEClient = (token: string): Client => {
  return createClient(
    createConfig({
      baseUrl: getBaseUrl(),
      auth: token,
      throwOnError: true,
    }),
  )
}
