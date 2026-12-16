import { Hero } from '@dmr.is/ui/components/Hero/Hero'
import { Box } from '@dmr.is/ui/components/island-is/Box'

import { PartnerClientsContainer } from '../../../containers/partner-clients/PartnerClientsContainer'
import { requireNavAccess } from '../../../lib/auth/requireNavAccess'
import { NAV_PATHS } from '../../../lib/constants'
import { headerText, partnerClientsText, sharedText } from '../../../lib/text'

export default async function ThjonustuadilarPage() {
  await requireNavAccess(NAV_PATHS.thjonustuadilar)

  return (
    <Box height="full">
      {/* The longest intro of the admin pages: it fills the image's height on
          desktop, where the Hero has no bottom margin, and would sit on the
          blue section without this. */}
      <Box paddingBottom={[0, 0, 0, 4]}>
        <Hero
          title={partnerClientsText.heroTitle}
          description={partnerClientsText.heroDescription}
          image={{
            src: '/assets/shaking-hands.svg',
            alt: partnerClientsText.heroTitle,
          }}
          breadcrumbs={{
            items: [
              {
                title: headerText.brand,
                href: NAV_PATHS.frontpage.href,
              },
              { title: sharedText.admin },
            ],
          }}
          variant="default"
          reverse
          imageSpan={'3/12'}
          withOffset={false}
        />
      </Box>
      <Box background="blue100" paddingY={5} style={{ minHeight: '100%' }}>
        <PartnerClientsContainer />
      </Box>
    </Box>
  )
}
