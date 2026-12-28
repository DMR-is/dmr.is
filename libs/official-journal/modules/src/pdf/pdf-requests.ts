/** The journal's own hosts. Older adverts have images on the last two. */
const JOURNAL_HOSTS = [
  'adverts.stjornartidindi.is',
  'www.stjornartidindi.is',
  'stjornartidindi.is',
]

const parseUrl = (url?: string): URL | null =>
  url && URL.canParse(url) ? new URL(url) : null

/** The host of a URL, for logs: the rest of it can hold advert content. */
export const getUrlHost = (url: string): string =>
  parseUrl(url)?.host ?? 'unknown'

/** The hosts that serve advert images. Uploads go to `ADVERTS_CDN_URL`. */
export const getAdvertImageHosts = (): Set<string> => {
  const uploads = parseUrl(process.env.ADVERTS_CDN_URL)?.host

  return new Set(uploads ? [...JOURNAL_HOSTS, uploads] : JOURNAL_HOSTS)
}

/**
 * What the page of a PDF loads: itself, what is written inline in it, and
 * advert images over https.
 */
export const isAdvertPdfRequest = (
  request: { url: string; resourceType: string },
  imageHosts: Set<string>,
): boolean => {
  const url = parseUrl(request.url)

  if (url?.protocol === 'data:' || url?.protocol === 'about:') {
    return true
  }

  return (
    url?.protocol === 'https:' &&
    request.resourceType === 'image' &&
    imageHosts.has(url.host)
  )
}
