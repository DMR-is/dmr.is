import { getServerSession } from 'next-auth'

import { Header } from '@dmr.is/ui/components/Header/Header'
import { HeaderLogin } from '@dmr.is/ui/components/Header/HeaderLogin'

import { SubscriptionFeeProvider } from '../../components/client-components/registration/SubscriptionFeeContext'
import { authOptions } from '../../lib/authOptions'
import { getSubscriptionFee } from '../../lib/subscription-fee'

export default async function RootLayout({
  register,
  login,
}: {
  register: React.ReactNode
  login: React.ReactNode
}) {
  const [session, fee] = await Promise.all([
    getServerSession(authOptions),
    getSubscriptionFee(),
  ])
  return (
    <SubscriptionFeeProvider fee={fee}>
      {session ? (
        <>
          <Header />
          {register}
        </>
      ) : (
        <>
          <HeaderLogin />
          {login}
        </>
      )}
    </SubscriptionFeeProvider>
  )
}
