import { LandingPageContent } from '#src/components/client-components/landing-page/LandingPage'
import { getBaseUrlFromServerSide } from '#src/lib/utils'

export const LandingPage = async () => {
  const baseUrl = getBaseUrlFromServerSide()

  return <LandingPageContent baseUrl={baseUrl} />
}
