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

// What the parser closes an open `<p>` at, and what never stays open.
const CLOSES_PARAGRAPH =
  /^(p|address|article|aside|blockquote|details|div|dl|fieldset|figcaption|figure|footer|form|h[1-6]|header|hr|main|nav|ol|pre|section|ul)$/
const NEVER_OPEN = /^(br|col|hr|img|input|link|meta|wbr)$/

/**
 * The PDF page has no doctype, and without one a browser leaves a table inside
 * its paragraph. The parser closes the paragraph at a `<table>`, which would
 * add an empty line, so it gets to see another name.
 *
 * With that paragraph open, the parser would match a stray `</p>` in a cell to
 * it and close the table too. A browser reads the stray tag as an empty
 * paragraph, so it is written as one.
 */
const readTablesAsBrowser = (html: string): string => {
  const open: Array<string> = []

  return html.replace(/<(\/?)([a-z][\w:-]*)/gi, (tag, slash, tagName) => {
    const name = tagName.toLowerCase()

    if (!slash) {
      if (open[open.length - 1] === 'p' && CLOSES_PARAGRAPH.test(name)) {
        open.pop()
      }
      if (!NEVER_OPEN.test(name)) {
        open.push(name)
      }
    } else {
      const start = open.lastIndexOf(name)
      if (name === 'p' && start < open.lastIndexOf('table')) {
        return '<p></p'
      }
      if (start !== -1) {
        open.length = start
      }
    }

    return name === 'table' ? `<${slash}x-table` : tag
  })
}

/**
 * Keeps the markup that adverts use in a PDF. Any other element is unwrapped
 * and its text kept. Unlike `simpleSanitize` it keeps the layout of signatures.
 */
export const sanitizeAdvertPdfHtml = (html?: string | null): string =>
  sanitizeHtml(readTablesAsBrowser(html ?? ''), OPTIONS)
