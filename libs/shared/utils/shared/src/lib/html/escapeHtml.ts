/**
 * Writes a plain-text value so that HTML shows it as it was typed. Change the
 * text (`toUpperCase()` and the like) before escaping it, not after: entity
 * names are case-sensitive.
 */
export const escapeHtml = (value?: string | null): string =>
  (value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
