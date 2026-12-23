import { type DefaultTreeAdapterMap, parse, serialize } from 'parse5'
import sanitizeHtml from 'sanitize-html'

// Words, numbers, units, quoted font names, `#hex` and the colour functions.
// Each step of the group takes one character or one whole colour function,
// which keeps the match linear.
const PLAIN_VALUE =
  /^(?=[^]{1,200}$)(?:[#\w\s.,/%+!'"-]|(?<![\w-])(?:rgba?|hsla?)\([\d\s.,%]*\))+$/i

const STYLE_PROPERTIES = new Set([
  ...['display', 'grid-template-columns', 'row-gap', 'float', 'clear'],
  ...['width', 'height', 'min-width', 'max-width'],
  ...['margin', 'margin-top', 'margin-right', 'margin-bottom', 'margin-left'],
  'padding',
  ...['padding-top', 'padding-right', 'padding-bottom', 'padding-left'],
  ...['', '-top', '-right', '-bottom', '-left'].flatMap((side) => [
    `border${side}`,
    ...['width', 'style', 'color'].map((part) => `border${side}-${part}`),
  ]),
  ...['border-collapse', 'border-spacing'],
  ...['background', 'background-color', 'color'],
  ...['font', 'font-family', 'font-size', 'font-style', 'font-weight'],
  ...['font-variant', 'line-height', 'letter-spacing', 'word-spacing'],
  ...['text-align', 'text-decoration', 'text-indent', 'text-transform'],
  ...['vertical-align', 'white-space', 'list-style', 'list-style-type'],
  ...['page-break-before', 'page-break-after', 'page-break-inside'],
  ...['break-before', 'break-after', 'break-inside'],
])

/**
 * Keeps the declarations with a known name and a plain value. Each one is read
 * on its own, as a browser does: `allowedStyles` drops the whole attribute when
 * one declaration is malformed, and older adverts have many of those.
 */
const cleanStyle = (style: string): string =>
  style
    .split(';')
    .map((declaration) => {
      const colon = declaration.indexOf(':')
      const property = declaration.slice(0, colon).trim().toLowerCase()
      const value = declaration.slice(colon + 1).trim()
      return STYLE_PROPERTIES.has(property) && PLAIN_VALUE.test(value)
        ? `${property}:${value}`
        : ''
    })
    .filter(Boolean)
    .join(';')

/**
 * The markup that adverts use: what the published adverts contain, and what
 * the signature, addition and publication templates write. Check those when
 * changing it.
 */
const OPTIONS: sanitizeHtml.IOptions = {
  allowedTags: [
    ...['h1', 'h2', 'h3', 'h4', 'h5', 'h6'],
    ...['p', 'br', 'hr', 'blockquote', 'pre', 'div', 'section', 'center'],
    ...['strong', 'b', 'em', 'i', 'u', 's', 'strike', 'ins', 'del', 'code'],
    ...['sub', 'sup', 'big', 'small', 'font', 'span', 'nobr', 'a', 'img'],
    ...['ol', 'ul', 'li', 'dir', 'dl', 'dt', 'dd'],
    ...['table', 'caption', 'colgroup', 'col', 'thead', 'tbody', 'tfoot'],
    ...['tr', 'th', 'td'],
  ],
  // The text inside these is never text for the reader.
  nonTextTags: ['script', 'style', 'textarea', 'option', 'title', 'noscript'],
  allowedAttributes: {
    '*': [
      ...['id', 'class', 'title', 'lang', 'dir', 'style'],
      ...['align', 'valign', 'width', 'height', 'bgcolor'],
    ],
    a: ['href', 'name', 'target', 'rel'],
    br: ['clear'],
    font: ['size', 'face', 'color'],
    hr: ['size', 'noshade', 'color'],
    img: ['src', 'alt', 'border', 'hspace', 'vspace'],
    ol: ['type', 'start'],
    ul: ['type'],
    li: ['type', 'value'],
    table: [
      ...['border', 'bordercolor', 'cellpadding', 'cellspacing'],
      ...['frame', 'rules'],
    ],
    col: ['span'],
    colgroup: ['span'],
    td: ['colspan', 'rowspan', 'nowrap', 'scope'],
    th: ['colspan', 'rowspan', 'nowrap', 'scope'],
  },
  // `cleanStyle` has done this already.
  parseStyleAttributes: false,
  allowedSchemes: ['http', 'https', 'mailto', 'tel'],
  allowedSchemesByTag: { img: ['https', 'data'] },
  transformTags: {
    '*': (tagName, { style, ...attribs }) => {
      const cleaned = style && cleanStyle(style)
      return {
        tagName,
        attribs: cleaned ? { ...attribs, style: cleaned } : attribs,
      }
    },
    'x-table': 'table',
    // The PDF page loads images over https only.
    img: (tagName, attribs) => ({
      tagName,
      attribs: attribs.src
        ? { ...attribs, src: attribs.src.replace(/^\s*http:/i, 'https:') }
        : attribs,
    }),
  },
}

type ParentNode = DefaultTreeAdapterMap['parentNode']

// Chrome nests elements no deeper than this, and `serialize` calls itself for
// each level.
const MAX_DEPTH = 512

/**
 * Writes the markup the way a browser reads it on the PDF page, with every tag
 * closed. The page has no doctype, and without one a browser leaves a table
 * inside its paragraph. The parser of `sanitize-html` closes the paragraph at a
 * `<table>`, which would add an empty line, so it gets to see another name.
 *
 * Markup that is nested too deeply comes back as it is.
 */
const readAsBrowser = (html: string): string => {
  const document = parse(html)
  let body: ParentNode = document
  let level: Array<ParentNode> = [document]

  for (let depth = 0; level.length > 0; depth++) {
    if (depth > MAX_DEPTH) {
      return html
    }

    for (const node of level) {
      if ('tagName' in node && node.tagName === 'body') {
        body = node
      } else if ('tagName' in node && node.tagName === 'table') {
        node.tagName = 'x-table'
      }
    }
    level = level
      .flatMap((node) => node.childNodes)
      .filter((child) => 'childNodes' in child)
  }

  return serialize(body)
}

/**
 * Keeps the markup that adverts use in a PDF. Any other element is unwrapped
 * and its text kept. Unlike `simpleSanitize` it keeps the layout of signatures.
 */
export const sanitizeAdvertPdfHtml = (html?: string | null): string =>
  sanitizeHtml(readAsBrowser(html ?? ''), OPTIONS)
