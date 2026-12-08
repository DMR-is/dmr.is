'use client'

import { createContext, useContext } from 'react'

// The formatted subscription fee, fetched once by the server layout
// of /skraning, whose @login and @register slots can't take props. null means
// the fee is unknown and the pages leave the amount out
const SubscriptionFeeContext = createContext<string | null>(null)

export const SubscriptionFeeProvider = ({
  fee,
  children,
}: {
  fee: string | null
  children: React.ReactNode
}) => (
  <SubscriptionFeeContext.Provider value={fee}>
    {children}
  </SubscriptionFeeContext.Provider>
)

export const useSubscriptionFee = () => useContext(SubscriptionFeeContext)
