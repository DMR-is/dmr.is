import type { AuthOptions } from 'next-auth'
import type { JWT } from 'next-auth/jwt'
import IdentityServer4 from 'next-auth/providers/identity-server4'

import { decodeJwt } from 'jose'

import { serverFetcher } from '@dmr.is/api-client/fetchers'
import { identityServerConfig as sharedIdentityServerConfig } from '@dmr.is/auth/identityServerConfig'
import { getLogger } from '@dmr.is/logging-next'

import { getClient } from './api/createClient'

type ErrorWithPotentialReqRes = Error & {
  request?: unknown
  response?: unknown
}
// This session timeout will be used to set the maxAge of the session cookie
// IDS has a max timeout on refresh tokens, so we set our session timeout to be slightly more
const SESSION_TIMEOUT = 60 * 60 * 8 + 30 // 8 hours and 30 seconds

const LOGGING_CATEGORY = 'next-auth'

// Local and deployed environments now use the same variable names. The previous
// LG_PUBLIC_WEB_CLIENT_ID / LG_PUBLIC_WEB_CLIENT_SECRET pair existed only because
// every app shared one shell: three web apps could not each hold their own
// ISLAND_IS_DMR_WEB_CLIENT_ID, so local dev used per-app names and switched back
// to the shared ones in production. Configuration now resolves per app, in that
// app's own process, so the workaround and the NODE_ENV branch are unnecessary.
// The app-specific scope stays -- that is genuinely per client, not per
// environment.
// Failures here are outages, not refusals: throwing sends NextAuth to /error
// with the generic message instead of "no access"
const SIGN_IN_FAILED = 'SignInFailed'

// The generated client hands back Date objects, but the token is JSON: store
// ISO strings so the value reads the same before and after a decode
const toIsoDate = (value: Date | string | null | undefined): string | null =>
  value ? new Date(value).toISOString() : null

const toSubscriptionFields = (member: {
  isActive: boolean
  subscribedFrom: Date | string | null
  subscribedTo: Date | string | null
}) => ({
  isActive: member.isActive,
  subscribedFrom: toIsoDate(member.subscribedFrom),
  subscribedTo: toIsoDate(member.subscribedTo),
})

export const identityServerConfig = {
  ...sharedIdentityServerConfig,
  scope: `openid offline_access profile @logbirtingablad.is/logbirtingabladid`,
}

async function authorize(
  nationalId?: string,
  accessToken?: string,
  idToken?: string,
) {
  if (!accessToken || !nationalId || !idToken) {
    return null
  }
  const client = getClient(accessToken, idToken)

  try {
    const { data: member, error } = await serverFetcher(() =>
      client.getMySubscriber(),
    )
    if (!member) {
      const logger = getLogger('authorize')

      logger.error('Failure authenticating', {
        error: error,
        category: LOGGING_CATEGORY,
      })
      throw new Error('Member not found')
    }

    return member
  } catch (e) {
    const error = e as ErrorWithPotentialReqRes

    if (error.request) {
      delete error.request
    }

    if (error.response) {
      delete error.response
    }

    return null
  }
}

export const authOptions: AuthOptions = {
  pages: {
    signIn: '/innskraning',
    error: '/error',
  },
  session: {
    strategy: 'jwt',
    maxAge: SESSION_TIMEOUT,
  },
  callbacks: {
    jwt: async ({ token, user, account, trigger }) => {
      if (user && account) {
        // On first sign-in, user will be available
        return {
          ...token,
          nationalId: user.nationalId,
          name: user.name ?? 'unknown',
          accessToken: account.access_token,
          refreshToken: account.refresh_token,
          userId: user.id,
          idToken: account.id_token,
          ...toSubscriptionFields(user),
        } as JWT
      }

      // If we trigger update, we need to refetch the user to see if isActive
      // or the subscription dates have changed
      if (trigger === 'update') {
        const member = await authorize(
          token.nationalId as string,
          token.accessToken as string,
          token.idToken as string,
        )
        if (member) {
          Object.assign(token, toSubscriptionFields(member))
        } else {
          // Leave the dates alone: nulling subscribedFrom would turn an
          // expired subscriber into a new one
          token.isActive = false
        }
      } else if (!('subscribedFrom' in token)) {
        // Tokens issued before the subscription dates were added have no such
        // keys, where a known missing date is null. Read as null, a subscriber
        // deactivated mid-term looks new and is offered a purchase, so fetch
        // the dates. If that fails the keys stay absent, purchase stays
        // unavailable, and the next request tries again.
        const member = await authorize(
          token.nationalId as string,
          token.accessToken as string,
          token.idToken as string,
        )
        if (member) {
          Object.assign(token, toSubscriptionFields(member))
        }
      }

      return token
      // Refresh token is handled in middleware
    },

    session: async ({ session, token }) => {
      session.user = {
        ...session.user,
        name: token.name as string,
        nationalId: token.nationalId,
        id: token.userId as string,
        isActive: token.isActive as boolean,
        subscribedFrom: token.subscribedFrom ?? null,
        subscribedTo: token.subscribedTo ?? null,
        subscriptionUnknown: !('subscribedFrom' in token),
      }

      // Add tokens to session
      session.accessToken = token.accessToken as string
      session.idToken = token.idToken as string

      // If token is invalid, set invalid flag to session
      if (token.invalid) {
        session.invalid = true
      }

      return session
    },
    signIn: async ({ user, account }) => {
      if (
        account?.provider === identityServerConfig.id &&
        account.access_token
      ) {
        if (!account?.id_token) {
          throw new Error(SIGN_IN_FAILED)
        }
        const decodedAccessToken = decodeJwt(account?.id_token) as JWT
        const nationalId = decodedAccessToken?.nationalId
        const authMember = await authorize(
          nationalId,
          account?.access_token,
          account?.id_token,
        )
        if (!authMember) {
          throw new Error(SIGN_IN_FAILED)
        }
        // Mutate user object to include roles, nationalId and displayName
        user.nationalId = authMember.nationalId
        user.id = authMember.id
        Object.assign(user, toSubscriptionFields(authMember))
        return true
      }

      throw new Error(SIGN_IN_FAILED)
    },
  },
  providers: [
    IdentityServer4({
      id: identityServerConfig.id,
      name: identityServerConfig.name,
      clientId: identityServerConfig.clientId,
      clientSecret: identityServerConfig.clientSecret,
      issuer: `https://${process.env.IDENTITY_SERVER_DOMAIN}`,
      authorization: {
        params: {
          scope: `${identityServerConfig.scope}`,
          domain: `https://${process.env.IDENTITY_SERVER_DOMAIN}`,
          protection: 'pkce',
          prompt: 'select_account',
        },
      },
    }),
  ],
}
