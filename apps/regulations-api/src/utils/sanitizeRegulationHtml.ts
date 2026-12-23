import sanitizeHtml from 'sanitize-html'

import { HTMLText } from '../routes/types'

const LENGTH = /^-?(\d+|\d*\.\d+)(px|pt|pc|em|rem|ex|ch|cm|mm|in|%)?$/i
const LENGTH_OR_AUTO = [LENGTH, /^auto$/i]

/** The image types that an editor can paste into the text as `data:` */
const PASTED_IMAGE = /^data:image\/(png|jpe?g|gif|webp);base64,/i

/**
 * The markup that regulations use: what the published texts contain, what the
 * editor and its cleanup (`@dmr.is/regulations-tools`) keep, and the marks that
 * `utils/diff.ts` adds. Check those when adding to it.
 */
const OPTIONS: sanitizeHtml.IOptions = {
  allowedTags: [
    ...['h1', 'h2', 'h3', 'h4', 'h5', 'h6'],
    ...['p', 'br', 'hr', 'blockquote', 'pre', 'div', 'section'],
    ...['strong', 'b', 'em', 'i', 'u', 's', 'sub', 'sup', 'font', 'span', 'a'],
    ...['ol', 'ul', 'li', 'img', 'ins', 'del'],
    ...['table', 'caption', 'colgroup', 'col', 'thead', 'tbody', 'tfoot'],
    ...['tr', 'th', 'td'],
  ],
  // The text inside these is never text for the reader.
  nonTextTags: ['script', 'style', 'textarea', 'option', 'title', 'noscript'],
  allowedAttributes: {
    '*': [
      'id',
      'class',
      'align',
      'style',
      'data-legacy-indenter',
      'data-diff*',
    ],
    a: ['href'],
    img: ['src', 'alt', 'width', 'height'],
    ol: ['type', 'start'],
    ul: ['type', 'start'],
    li: ['value'],
    table: ['border'],
    th: ['colspan', 'rowspan', 'scope'],
    td: ['colspan', 'rowspan'],
  },
  allowedStyles: {
    '*': {
      display: [/^table$/i],
      'margin-left': LENGTH_OR_AUTO,
      'margin-right': LENGTH_OR_AUTO,
      'text-indent': [LENGTH],
      'text-align': [/^(left|right|center|justify)$/i],
      'border-collapse': [/^(collapse|separate)$/i],
      width: LENGTH_OR_AUTO,
    },
  },
  allowedSchemes: ['http', 'https', 'mailto'],
  allowedSchemesByTag: { img: ['https', 'data'] },
  allowedSchemesAppliedToAttributes: ['href', 'src'],
  transformTags: {
    // Only an absolute address can be loaded when the PDF is rendered, and the
    // page loads images over https only.
    img: (tagName, { src = '', ...attribs }) => {
      const secureSrc = src.replace(/^http:/i, 'https:')
      const canLoad =
        /^https:\/\//i.test(secureSrc) || PASTED_IMAGE.test(secureSrc)
      return {
        tagName,
        attribs: canLoad ? { src: secureSrc, ...attribs } : attribs,
      }
    },
  },
}

/**
 * Keeps the markup that regulations use. Any other element is unwrapped and its
 * text kept.
 */
export const sanitizeRegulationHtml = (html: HTMLText): HTMLText =>
  sanitizeHtml(html, OPTIONS) as HTMLText
