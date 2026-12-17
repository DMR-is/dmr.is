'use client'

import { createContext, useContext } from 'react'

// The formatted subscription fee, fetched once by the server layout of
// /skraning, whose @login and @register slots can't take props
const SubscriptionFeeContext = createContext<string | undefined>(undefined)

export const SubscriptionFeeProvider = ({
  fee,
  children,
}: {
  fee: string
  children: React.ReactNode
}) => (
  <SubscriptionFeeContext.Provider value={fee}>
    {children}
  </SubscriptionFeeContext.Provider>
)

export const useSubscriptionFee = (): string => {
  const fee = useContext(SubscriptionFeeContext)
  if (fee === undefined) {
    throw new Error(
      'useSubscriptionFee must be used inside SubscriptionFeeProvider',
    )
  }
  return fee
}
