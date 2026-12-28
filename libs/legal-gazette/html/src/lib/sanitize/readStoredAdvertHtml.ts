import { decodeBase64Html } from './decodeBase64Html'
import { sanitizeLegalGazetteHtml } from './sanitizeLegalGazetteHtml'

/**
 * Advert HTML as it should be read from the database. Some older rows hold
 * base64 and are returned as clean HTML. Everything else is returned exactly
 * as stored: reading an advert must not change it.
 */
export const readStoredAdvertHtml = <T extends string | null | undefined>(
  stored: T,
): T => {
  if (typeof stored !== 'string') return stored
  const html = decodeBase64Html(stored)
  return html === null ? stored : (sanitizeLegalGazetteHtml(html) as T)
}
