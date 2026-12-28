import { useEffect, useState } from 'react'

import { getLogger } from '@dmr.is/logging-next'

const logger = getLogger('AdvertHtml')

/** Each loads its sanitizer on demand: they are large. */
const cleaners = {
  advert: () =>
    import('@dmr.is/utils-shared/html/cleanLegacyHtml').then(
      (m) => m.sanitizeAdvertForDisplay,
    ),
  regulationDiff: () =>
    import('@dmr.is/utils-shared/html/cleanLegacyHtml').then(
      (m) => m.sanitizeRegulationDiffForDisplay,
    ),
  editor: () =>
    import('@dmr.is/utils-shared/html/sanitizeAdvertForEditor').then(
      (m) => m.sanitizeAdvertForEditor,
    ),
}

// The sanitizers read tags that overlap, as in `<i><p>a</i>b</p>`, differently
// from a browser, and older adverts have many. So the browser puts them in
// order first, in an inert document: nothing parsed here loads or runs.
const closeTags = (html: string) => {
  const root = document.implementation
    .createHTMLDocument('')
    .createElement('div')
  root.innerHTML = html
  return root.innerHTML
}

export type HtmlKind = keyof typeof cleaners

/**
 * Stored HTML, cleaned for the place it goes to, with `after` cleaned on its
 * own and put behind it. `cleaned` is undefined until the sanitizer has loaded,
 * and stays undefined when it can't be.
 */
export const useCleanedHtml = (kind: HtmlKind, html: string, after = '') => {
  const [cleaned, setCleaned] = useState<string>()
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let current = true
    setFailed(false)
    cleaners[kind]()
      .then((clean) => {
        if (current)
          setCleaned(clean(closeTags(html)) + clean(closeTags(after)))
      })
      .catch((e) => {
        // Usually a tab left open across a release, whose chunks are gone
        if (!current) return
        logger.error('Failed to clean stored HTML', {
          kind,
          error: e instanceof Error ? e.message : String(e),
        })
        setCleaned(undefined)
        setFailed(true)
      })
    return () => {
      current = false
    }
  }, [kind, html, after])

  return { cleaned, failed }
}
