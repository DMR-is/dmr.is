const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/
const TAG = /<\/?[a-z]/i

/**
 * Advert HTML can arrive as base64, which is how the application form sends
 * it. Returns the HTML, or null when the text is not base64 of HTML.
 *
 * Plain words such as "Test" are valid base64 too, so the text counts as
 * encoded only when it decodes to valid UTF-8 with markup in it.
 */
export const decodeBase64Html = (text: string): string | null => {
  if (text.length % 4 !== 0 || !BASE64.test(text)) return null

  const bytes = Buffer.from(text, 'base64')
  const html = bytes.toString('utf-8')
  // Invalid UTF-8 decodes to replacement characters, which encode differently.
  const isText = Buffer.from(html, 'utf-8').equals(bytes)

  return isText && TAG.test(html) ? html : null
}
