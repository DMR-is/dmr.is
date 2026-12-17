/** @jest-environment node */
import type { Account, AuthOptions, Session, User } from 'next-auth'
import type { JWT } from 'next-auth/jwt'

import type { SubscriberDto } from '../gen/fetch'
import { authOptions, identityServerConfig } from './authOptions'
import { getSubscriptionState } from './subscription-state'

const mockGetMySubscriber = jest.fn()

jest.mock('./api/createClient', () => ({
  getClient: () => ({ getMySubscriber: mockGetMySubscriber }),
}))
jest.mock('jose', () => ({
  decodeJwt: () => ({ nationalId: '0101302989' }),
}))

type Callbacks = Required<NonNullable<AuthOptions['callbacks']>>
type JwtParams = Parameters<Callbacks['jwt']>[0]
type SessionParams = Parameters<Callbacks['session']>[0]
type SignInParams = Parameters<Callbacks['signIn']>[0]

const callbacks = authOptions.callbacks as Callbacks

const account = {
  provider: identityServerConfig.id,
  type: 'oauth',
  providerAccountId: 'provider-account',
  access_token: 'access-token',
  refresh_token: 'refresh-token',
  id_token: 'id-token',
} as Account

const member = (overrides: Partial<SubscriberDto>): SubscriberDto => ({
  id: 'subscriber-1',
  nationalId: '0101302989',
  name: 'Jón Jónsson',
  email: null,
  isActive: false,
  subscribedFrom: null,
  subscribedTo: null,
  ...overrides,
})

const toSession = (token: JWT) =>
  callbacks.session({
    session: { user: {} } as Session,
    token,
  } as SessionParams) as Promise<Session>

describe('authOptions subscription fields', () => {
  beforeEach(() => {
    mockGetMySubscriber.mockReset()
  })

  it('carries subscribedFrom and subscribedTo from sign-in into the session', async () => {
    // The generated client hands back Date objects
    mockGetMySubscriber.mockResolvedValue(
      member({
        isActive: false,
        subscribedFrom: new Date('2025-03-01T10:00:00.000Z'),
        subscribedTo: null,
      }),
    )
    const user = { id: 'idp-user' } as User

    await callbacks.signIn({ user, account } as SignInParams)
    const token = (await callbacks.jwt({
      token: {} as JWT,
      user,
      account,
    } as JwtParams)) as JWT
    const session = await toSession(token)

    expect(token.subscribedFrom).toBe('2025-03-01T10:00:00.000Z')
    expect(token.subscribedTo).toBeNull()
    expect(session.user).toMatchObject({
      isActive: false,
      subscribedFrom: '2025-03-01T10:00:00.000Z',
      subscribedTo: null,
    })
  })

  it('refreshes both fields from the API on update()', async () => {
    mockGetMySubscriber.mockResolvedValue(
      member({
        isActive: true,
        subscribedFrom: new Date('2025-03-01T10:00:00.000Z'),
        subscribedTo: new Date('2027-12-08T12:00:00.000Z'),
      }),
    )
    const expiredToken = {
      nationalId: '0101302989',
      accessToken: 'access-token',
      idToken: 'id-token',
      isActive: false,
      subscribedFrom: '2025-03-01T10:00:00.000Z',
      subscribedTo: null,
    } as JWT

    const token = (await callbacks.jwt({
      token: expiredToken,
      trigger: 'update',
    } as JwtParams)) as JWT
    const session = await toSession(token)

    expect(session.user).toMatchObject({
      isActive: true,
      subscribedFrom: '2025-03-01T10:00:00.000Z',
      subscribedTo: '2027-12-08T12:00:00.000Z',
    })
  })

  it('keeps the dates when update() cannot reach the subscriber', async () => {
    mockGetMySubscriber.mockRejectedValue(new Error('network down'))
    const expiredToken = {
      nationalId: '0101302989',
      accessToken: 'access-token',
      idToken: 'id-token',
      isActive: false,
      subscribedFrom: '2025-03-01T10:00:00.000Z',
      subscribedTo: null,
    } as JWT

    const token = (await callbacks.jwt({
      token: expiredToken,
      trigger: 'update',
    } as JwtParams)) as JWT

    // Nulling subscribedFrom here would demote an expired subscriber to "new"
    expect(token).toMatchObject({
      isActive: false,
      subscribedFrom: '2025-03-01T10:00:00.000Z',
      subscribedTo: null,
    })
  })

  describe('a token issued before the subscription dates were added', () => {
    const now = new Date('2026-12-08T12:00:00.000Z')
    // No subscribedFrom or subscribedTo keys at all
    const legacyToken = () =>
      ({
        nationalId: '0101302989',
        accessToken: 'access-token',
        idToken: 'id-token',
        isActive: false,
      }) as JWT

    it('loads the dates, so a subscriber deactivated mid-term gets the notice, not a purchase', async () => {
      mockGetMySubscriber.mockResolvedValue(
        member({
          isActive: false,
          subscribedFrom: new Date('2026-03-01T10:00:00.000Z'),
          subscribedTo: new Date('2027-03-01T10:00:00.000Z'),
        }),
      )

      const token = (await callbacks.jwt({
        token: legacyToken(),
      } as JwtParams)) as JWT
      const session = await toSession(token)

      expect(mockGetMySubscriber).toHaveBeenCalledTimes(1)
      expect(session.user).toMatchObject({
        subscribedFrom: '2026-03-01T10:00:00.000Z',
        subscribedTo: '2027-03-01T10:00:00.000Z',
        subscriptionUnknown: false,
      })
      expect(getSubscriptionState(session.user, now)).toBe('deactivated')
    })

    it('leaves the state unknown, with no purchase, when the subscriber cannot be loaded', async () => {
      mockGetMySubscriber.mockRejectedValue(new Error('network down'))

      const token = (await callbacks.jwt({
        token: legacyToken(),
      } as JwtParams)) as JWT
      const session = await toSession(token)

      expect('subscribedFrom' in token).toBe(false)
      expect(session.user.subscriptionUnknown).toBe(true)
      expect(getSubscriptionState(session.user, now)).toBe('unknown')
    })

    it('still loads a first-time subscriber as new', async () => {
      mockGetMySubscriber.mockResolvedValue(member({ isActive: false }))

      const token = (await callbacks.jwt({
        token: legacyToken(),
      } as JwtParams)) as JWT
      const session = await toSession(token)

      expect(getSubscriptionState(session.user, now)).toBe('new')
    })
  })

  it('does not call the API for a token that already has the dates, even null ones', async () => {
    const token = {
      nationalId: '0101302989',
      accessToken: 'access-token',
      idToken: 'id-token',
      isActive: false,
      subscribedFrom: null,
      subscribedTo: null,
    } as JWT

    await callbacks.jwt({ token } as JwtParams)

    expect(mockGetMySubscriber).not.toHaveBeenCalled()
  })
})
