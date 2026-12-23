import { ErrorBoundary } from 'react-error-boundary'

import {
  fetchQueryWithHandler,
  HydrateClient,
} from '@dmr.is/trpc/client/server'

import { RelatedPublicationsContainer } from '#src/containers/RelatedPublicationsContainer'
import { trpc } from '#src/lib/trpc/client/server'
import { handlePublicationRedirects } from '#src/lib/utils/url-helpers'

export const dynamic = 'force-dynamic'

export default async function RelatedPublications({
  params,
}: {
  params: Promise<{ publicationNumber: string; version: string }>
}) {
  const awaitedParams = await params
  // Handle redirects for UUIDs and lowercase versions
  const { publicationNumber, version } = await handlePublicationRedirects(
    awaitedParams.publicationNumber,
    awaitedParams.version,
  )

  await fetchQueryWithHandler(
    trpc.getRelatedPublications.queryOptions({
      publicationNumber,
      version,
    }),
  )

  return (
    <HydrateClient>
      <ErrorBoundary fallback={null}>
        <RelatedPublicationsContainer
          publicationNumber={publicationNumber}
          version={version}
        />
      </ErrorBoundary>
    </HydrateClient>
  )
}
