/** @jest-environment jsdom */
import { act } from 'react'
import { createRoot, Root } from 'react-dom/client'

import { StoredHtmlEditor } from '../editor/StoredHtmlEditor'
import { AdvertHtml } from './AdvertHtml'

jest.mock('./AdvertHtml.css', () => ({ area: 'area' }))

const mockLoggerError = jest.fn()
jest.mock('@dmr.is/logging-next', () => ({
  getLogger: () => ({
    error: (...args: unknown[]) => mockLoggerError(...args),
  }),
}))
jest.mock('@dmr.is/ui/components/island-is/AlertMessage', () => ({
  AlertMessage: ({ title }: { title: string }) => <p role="alert">{title}</p>,
}))
// Shows the value it starts with, as the real editor does
jest.mock('../editor/Editor', () => {
  const { useState } = jest.requireActual('react')
  return {
    HTMLEditor: ({ defaultValue }: { defaultValue: string }) => {
      const [value] = useState(defaultValue)
      return <pre>{value}</pre>
    },
  }
})

// The real sanitizers, unless a test makes them fail
let mockFails = false
jest.mock('@dmr.is/utils-shared/html/cleanLegacyHtml', () => {
  const actual = jest.requireActual('@dmr.is/utils-shared/html/cleanLegacyHtml')
  return {
    get sanitizeAdvertForDisplay() {
      if (mockFails) throw new Error('Loading chunk failed')
      return actual.sanitizeAdvertForDisplay
    },
    sanitizeRegulationDiffForDisplay: actual.sanitizeRegulationDiffForDisplay,
  }
})
jest.mock('@dmr.is/utils-shared/html/sanitizeAdvertForEditor', () => {
  const actual = jest.requireActual(
    '@dmr.is/utils-shared/html/sanitizeAdvertForEditor',
  )
  return {
    get sanitizeAdvertForEditor() {
      if (mockFails) throw new Error('Loading chunk failed')
      return actual.sanitizeAdvertForEditor
    },
  }
})

// Loading the sanitizers is slow with an empty Jest cache, so no test waits for it
beforeAll(async () => {
  await import('@dmr.is/utils-shared/html/cleanLegacyHtml')
  await import('@dmr.is/utils-shared/html/sanitizeAdvertForEditor')
}, 30000)

let container: HTMLDivElement
let root: Root

const render = (element: React.ReactElement) =>
  act(async () => root.render(element))

beforeEach(() => {
  ;(
    globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
  ).IS_REACT_ACT_ENVIRONMENT = true
  mockFails = false
  mockLoggerError.mockReset()
  container = document.createElement('div')
  root = createRoot(container)
})

afterEach(() => act(() => root.unmount()))

describe('AdvertHtml', () => {
  it('shows an advert with its formatting', async () => {
    const html =
      '<h3 class="article__title">1. gr.</h3><p align="center">Texti</p>'
    await render(<AdvertHtml className="text" html={html} />)

    expect(container.innerHTML).toBe(`<div class="area text">${html}</div>`)
  })

  it('shows nothing until the text is ready', () => {
    act(() => root.render(<AdvertHtml html="<p>Texti</p>" />))

    expect(container.innerHTML).toBe('')
  })

  it('shows the new text when it changes', async () => {
    await render(<AdvertHtml html="<p>a</p>" />)
    await render(<AdvertHtml html="<p>b</p>" />)

    expect(container.textContent).toBe('b')
  })

  it('keeps the signature out of an element that the text leaves open', async () => {
    await render(
      <AdvertHtml
        html="<p>a</p><blockquote>b"
        signatureHtml='<div class="signature">Undirritun</div>'
      />,
    )

    expect(container.innerHTML).toBe(
      '<div class="area"><p>a</p><blockquote>b</blockquote><div class="signature">Undirritun</div></div>',
    )
  })

  it('reads overlapping tags as a browser does', async () => {
    await render(<AdvertHtml html='<i><p align="center">a</i>b</p>' />)

    expect(container.innerHTML).toBe(
      '<div class="area"><i></i><p align="center"><i>a</i>b</p></div>',
    )
  })

  it('keeps the marks of a change to a regulation', async () => {
    const html =
      '<p><del class="diffmod">a</del><ins class="diffmod">b</ins></p>'
    await render(<AdvertHtml kind="regulationDiff" html={html} />)

    expect(container.innerHTML).toBe(`<div class="area">${html}</div>`)
  })

  it('shows an error instead of the text when it cannot be prepared', async () => {
    mockFails = true
    await render(<AdvertHtml html="<p>Texti</p>" />)

    expect(container.querySelector('[role="alert"]')).not.toBeNull()
    expect(container.textContent).not.toContain('Texti')
    expect(mockLoggerError).toHaveBeenCalledTimes(1)
  })
})

describe('StoredHtmlEditor', () => {
  const editor = (html: string) => (
    <StoredHtmlEditor defaultValue={html} handleUpload={jest.fn()} />
  )

  it('gives the editor the whole text when it starts', async () => {
    const html =
      '<p class="Dags" id="a" style="margin-left:2em">a <span data-legacy-indenter>b</span></p>'
    await render(editor(html))

    expect(container.querySelector('pre')?.textContent).toBe(html)
  })

  it('shows an error instead of the editor when the text cannot be prepared', async () => {
    mockFails = true
    await render(editor('<p>Texti</p>'))

    expect(container.querySelector('pre')).toBeNull()
    expect(container.querySelector('[role="alert"]')).not.toBeNull()
  })
})
