/** @jest-environment jsdom */
import { type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'

import { PublicationDetails } from '#src/lib/trpc/types'

import { PublicationSidebar } from './PublicationSidebar'

const mockLink = jest.fn()

const mockChildren = ({ children }: { children: ReactNode }) => <>{children}</>
jest.mock('@dmr.is/ui/components/island-is/Box', () => ({
  Box: (props: { children: ReactNode }) => mockChildren(props),
}))
jest.mock('@dmr.is/ui/components/island-is/Button', () => ({
  Button: (props: { children: ReactNode }) => mockChildren(props),
}))
jest.mock('@dmr.is/ui/components/island-is/Stack', () => ({
  Stack: (props: { children: ReactNode }) => mockChildren(props),
}))
jest.mock('@dmr.is/ui/components/island-is/Text', () => ({
  Text: (props: { children: ReactNode }) => mockChildren(props),
}))
jest.mock('@dmr.is/ui/components/island-is/LinkV2', () => ({
  LinkV2: (props: { children: ReactNode }) => {
    mockLink(props)
    return mockChildren(props)
  },
}))

const renderSidebar = (pdfUrl?: string) => {
  const publication: PublicationDetails = {
    advert: {
      id: 'advert-1',
      title: 'Auglýsing',
      publicationNumber: '20300110001',
      category: { title: 'Innkallanir' },
      type: { title: 'Innköllun' },
    },
    html: '<p>Auglýsing</p>',
    publication: {
      id: 'pub-1',
      version: 'A',
      isLegacy: false,
      publishedAt: '2030-01-10T09:00:00.000Z',
      pdfUrl,
    },
  } as PublicationDetails
  const root = createRoot(document.createElement('div'))
  flushSync(() => root.render(<PublicationSidebar publication={publication} />))
  root.unmount()
}

describe('PublicationSidebar', () => {
  it('links to the PDF route without prefetching it', () => {
    renderSidebar()

    expect(mockLink).toHaveBeenCalledWith(
      expect.objectContaining({
        href: '/api/adverts/advert-1/pdf?version=A',
        prefetch: false,
      }),
    )
  })

  it('links to the stored PDF when there is one', () => {
    renderSidebar('https://files.test/advert-1.pdf')

    expect(mockLink).toHaveBeenCalledWith(
      expect.objectContaining({ href: 'https://files.test/advert-1.pdf' }),
    )
  })
})
