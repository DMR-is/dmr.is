import { HTMLText } from '../routes/types'

const ENTITIES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
}

/** Plain text as HTML, for use as text or inside a quoted attribute. */
export const escapeHtml = (text: string): HTMLText =>
  text.replace(/[&<>"']/g, (char) => ENTITIES[char] ?? char) as HTMLText
