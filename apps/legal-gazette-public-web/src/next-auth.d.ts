import { SubscriberDto } from './gen/fetch'

declare module 'next-auth' {
  // The subscription dates cross a JSON boundary (token, session), so they are
  // ISO strings here, not the Date objects SubscriberDto declares
  interface User
    extends DefaultUser,
      Omit<SubscriberDto, 'subscribedFrom' | 'subscribedTo'> {
    subscribedFrom: string | null
    subscribedTo: string | null
    // True when the dates could not be loaded for a token issued before they
    // were added: the subscription state is not known
    subscriptionUnknown?: boolean
    accessToken?: string
    refreshToken?: string
    idToken?: string
    nationalId?: string
  }

  interface Session {
    accessToken: string
    idToken: string
    scope?: string | string[]
    expires?: string
    user: User
    invalid?: boolean
    apiBasePath: string
  }
}

declare module 'next-auth/jwt' {
  /** Returned by the `jwt` callback and `getToken`, when using JWT sessions */
  interface JWT {
    accessToken: string
    refreshToken?: string
    idToken?: string
    nationalId?: string
    isActive?: boolean
    // Absent on tokens issued before these fields were added
    subscribedFrom?: string | null
    subscribedTo?: string | null
    name?: string
    invalid?: boolean
    error?: string
  }
}
