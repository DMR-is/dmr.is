import { Suspense } from 'react'

import { Hero } from '@dmr.is/ui/components/Hero/Hero'
import { Box } from '@dmr.is/ui/components/island-is/Box'
import { SearchDashboardLoading } from '@dmr.is/ui/components/SearchDashboard/SearchDashboardLoading'

import { SystemSettingsContainer } from '#src/containers/system-settings/SystemSettingsContainer'
import { requireNavAccess } from '#src/lib/auth/requireNavAccess'
import { NAV_PATHS } from '#src/lib/constants'
import { headerText, systemSettingsText } from '#src/lib/text'

export default async function KerfisstillingarPage() {
  await requireNavAccess(NAV_PATHS.kerfisstillingar)

  return (
    <Box height="full">
      <Hero
        title={systemSettingsText.heroTitle}
        description={systemSettingsText.heroDescription}
        image={{
          src: '/assets/image-with-text-1.svg',
          alt: systemSettingsText.heroImageAlt,
        }}
        breadcrumbs={{
          items: [
            {
              title: headerText.brand,
              href: NAV_PATHS.frontpage.href,
            },
            { title: NAV_PATHS.kerfisstillingar.title },
          ],
        }}
        variant="default"
        reverse
        imageSpan={'3/12'}
        withOffset={false}
      />
      <Box background="blue100" paddingY={5} style={{ minHeight: '100%' }}>
        <Suspense fallback={<SearchDashboardLoading />}>
          <SystemSettingsContainer />
        </Suspense>
      </Box>
    </Box>
  )
}
