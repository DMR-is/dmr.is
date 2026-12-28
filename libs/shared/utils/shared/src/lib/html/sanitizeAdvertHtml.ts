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
 * Keeps the declarations with a known name and a plain value, as they are
 * written: the editor recognises a centred list by its exact `style`. Each one
 * is read on its own, as a browser does: `allowedStyles` drops the whole
 * attribute when one declaration is malformed, and older adverts have many of
 * those.
 */
const cleanStyle = (style: string): string => {
  const cleaned = style
    .split(';')
    .flatMap((declaration) => {
      if (!declaration.trim()) return declaration
      const colon = declaration.indexOf(':')
      const property = declaration.slice(0, colon).toLowerCase()
      const value = declaration.slice(colon + 1)
      return STYLE_PROPERTIES.has(property.trim()) &&
        PLAIN_VALUE.test(value.trim())
        ? `${property}:${value}`
        : []
    })
    .join(';')

  return /[^;\s]/.test(cleaned) ? cleaned : ''
}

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
    '*': (tagName, attribs) => {
      const { style, ...others } = attribs
      const cleaned = style && cleanStyle(style)
      return {
        tagName,
        attribs: cleaned ? { ...attribs, style: cleaned } : others,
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

const renameTables = (html: string): string =>
  html.replace(/<(\/?)table(?=[\s/>])/gi, '<$1x-table')

/**
 * Keeps the markup that adverts use, for adverts that are stored and for their
 * PDFs. Any other element is unwrapped and its text kept. Unlike
 * `simpleSanitize` it keeps the layout of signatures.
 *
 * The PDF page has no doctype, and without one a browser leaves a table inside
 * its paragraph. The parser closes the paragraph at a `<table>`, which would
 * add an empty line, so it gets to see another name.
 *
 * With that paragraph open, a stray `</p>` in a cell closes the table too. The
 * parser reports that, and the markup is then read with the tables as they are:
 * an empty line is better than a cell outside its table.
 */
export const sanitizeAdvertHtml = (html?: string | null): string => {
  const source = html ?? ''
  let isTableCutShort = false

  // `onCloseTag` is missing from the types of the package.
  const options: sanitizeHtml.IOptions & {
    onCloseTag: (name: string, isImplied: boolean) => void
  } = {
    ...OPTIONS,
    onCloseTag: (name, isImplied) => {
      isTableCutShort ||= isImplied && name === 'x-table'
    },
  }
  const cleaned = sanitizeHtml(renameTables(source), options)

  return isTableCutShort ? sanitizeHtml(source, OPTIONS) : cleaned
}
