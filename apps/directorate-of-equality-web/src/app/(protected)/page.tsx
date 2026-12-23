import { getServerSession } from 'next-auth'

import { Suspense } from 'react'

import { Box } from '@dmr.is/ui/components/island-is/Box'

import { HeroContainer } from '#src/containers/front-page/HeroContainer'
import { PanelsContainer } from '#src/containers/front-page/PanelsContainer'
import { SectionContainer } from '#src/containers/front-page/SectionContainer'
import { authOptions } from '#src/lib/auth/authOptions'

export default async function IndexPage() {
  const session = await getServerSession(authOptions)

  return (
    <Box marginTop={[2, 4]}>
      <HeroContainer userName={session?.user?.name} />
      <Suspense fallback={null}>
        <SectionContainer userId={session?.user?.id} />
      </Suspense>
      <PanelsContainer />
    </Box>
  )
}
