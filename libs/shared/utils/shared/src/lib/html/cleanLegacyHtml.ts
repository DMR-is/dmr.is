import render from 'dom-serializer'
import { ChildNode, Document, Element, Node } from 'domhandler'
import { findAll, findOne, getText } from 'domutils'
import { parseDocument } from 'htmlparser2'
import sanitizeHtml from 'sanitize-html'

function despaceIfSpacedOut(input: string): string {
  const s = input ?? ''

  // do we have long runs of "nonspace space nonspace"?
  if (!/(\S\s){10,}\S/.test(s)) return s

  const PLACEHOLDER = '\u0007' // unlikely char
  return (
    s
      // 1) Protect original word boundaries
      .replace(/ {2,}/g, PLACEHOLDER)
      // 2) Remove all remaining (single) spaces — these are the injected inter-letter spaces
      .replace(/ /g, '')
      // 3) Restore single spaces at original word boundaries
      .replace(new RegExp(PLACEHOLDER, 'g'), ' ')
  )
}

const isElement = (n: Node): n is Element => (n as Element).type === 'tag'
const tag = (n: Node) => (isElement(n) ? n.name.toLowerCase() : '')

// Render innerHTML of a node list
function renderChildren(children: ChildNode[]): string {
  return children.map((n) => render(n as any)).join('')
}
// Render whole document (its children only)
function renderDocument(doc: Document): string {
  return renderChildren(doc.children)
}

// Remove a node but keep its children (unwrap)
function unwrapTagInPlace(el: Element) {
  const parent = el.parent as Element | Document | null
  if (!parent) return
  const i = parent.children.indexOf(el)
  if (i < 0) return
  const kids = el.children
  for (const k of kids) (k as any).parent = parent
  parent.children.splice(i, 1, ...kids)
}

// Decode/normalize style values (strip HTML-encoded quotes & wrapping quotes)
function normalizeStyle(val?: string): string {
  if (!val) return ''
  let s = val.replace(/&quot;|&#34;/g, '"').trim()

  if (
    s.length >= 2 &&
    ((s.startsWith('"') && s.endsWith('"')) ||
      (s.startsWith("'") && s.endsWith("'")))
  ) {
    s = s.slice(1, -1).trim()
  }

  s = s.replace(/\s*;\s*/g, '; ').replace(/;+\s*$/g, '')
  return s
}
// Ensure text-align:center in a style string
function ensureTextAlignCenter(style?: string): string {
  const s = normalizeStyle(style)
  if (/(^|;)\s*text-align\s*:/i.test(s)) return s
  return s ? `${s}; text-align:center` : 'text-align:center'
}

// Detect if an element (or its subtree) contains any block-level element
const BLOCKS = new Set([
  'div',
  'p',
  'table',
  'thead',
  'tbody',
  'tfoot',
  'tr',
  'th',
  'td',
  'ul',
  'ol',
  'li',
  'pre',
  'blockquote',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'hr',
])
function hasBlockDescendant(n: Element): boolean {
  return !!findOne((x) => isElement(x) && BLOCKS.has(tag(x)), [n])
}

// Return which ad class is present up to a stop ancestor
type AdKind = 'advertSubSerial' | 'advertText' | null
function adClassUpTo(node: Node, stopAt: Element): AdKind {
  let p: any = node
  while (p && p !== stopAt) {
    if (isElement(p) && p.attribs?.class) {
      if (/\badvertSubSerial\b/.test(p.attribs.class)) return 'advertSubSerial'
    }
    p = p.parent
  }
  return null
}

// ---------- body extraction ----------
function extractBodyInnerDom(html: string): { inner: string | null } {
  const doc = parseDocument(html ?? '')
  const body = findOne(
    (n) => isElement(n) && tag(n) === 'body',
    [doc],
  ) as Element | null
  if (!body) return { inner: null }
  return { inner: renderChildren(body.children) }
}

// ---------- root-only table rewrite (runs only when there is NO <body>) ----------
function rewriteRootTablesOnly(html: string): string {
  const doc: Document = parseDocument(html ?? '')

  // 1) Remove all <meta> anywhere
  const metas = findAll(
    (n) => isElement(n) && tag(n) === 'meta',
    [doc],
  ) as Element[]
  metas.forEach(unwrapTagInPlace)

  // 2) For each top-level <table>, flatten it
  for (const child of [...doc.children]) {
    if (!(isElement(child) && tag(child) === 'table')) continue

    const table = child

    // Collect cells whose NEAREST ancestor table is THIS root table
    const cells = findAll(
      (n) => {
        if (!(isElement(n) && (tag(n) === 'td' || tag(n) === 'th')))
          return false
        // nearest ancestor table
        let p: any = n.parent
        while (p && !(isElement(p) && tag(p) === 'table')) p = p.parent
        return p === table
      },
      [table],
    ) as Element[]

    // Build replacement nodes
    const replacements: Element[] = []
    for (const cell of cells) {
      const ad = adClassUpTo(cell, table) // which ad kind (if any)
      // Decide wrapper tag:
      let wrapperTag: 'p' | 'div' = 'div'
      if (ad === 'advertSubSerial' && !hasBlockDescendant(cell)) {
        wrapperTag = 'p'
      }

      // Create wrapper and move children
      const el = new Element(wrapperTag, { ...cell.attribs })
      el.children = cell.children
      for (const ch of el.children) (ch as any).parent = el

      // Style & class cleanup for ads
      if (ad) {
        el.attribs = el.attribs || {}
        el.attribs.style = ensureTextAlignCenter(el.attribs.style)
        if (el.attribs.class) {
          const kept = el.attribs.class
            .split(/\s+/)
            .filter((c) => c && !/\b(advertSubSerial)\b/.test(c))
            .join(' ')
          if (kept) el.attribs.class = kept
          else delete el.attribs.class
        }
      }

      // Drop empty ad wrappers (avoid empty <p> at bottom)
      const text = getText(el).replace(/\s+/g, '')
      const hasImgOrBr = !!findOne(
        (n) => isElement(n) && (tag(n) === 'img' || tag(n) === 'br'),
        [el],
      )
      if (ad && !text && !hasImgOrBr) {
        continue // skip pushing an empty ad node
      }

      replacements.push(el)
    }

    // Replace this root table with the replacements
    const parent = table.parent as Document
    const idx = parent.children.indexOf(table)
    if (idx >= 0) {
      replacements.forEach((d) => ((d as any).parent = parent))
      parent.children.splice(idx, 1, ...replacements)
    }
  }

  return renderDocument(doc)
}

// ---------- sanitize-html config ----------

// The frame scrolls, so a wide table can't break the page, but an absurd width
// still makes it unreadable. Pasted widths are px, pt or %.
const boundedWidth = {
  width: [/^\d{1,4}(\.\d+)?(px|pt)?$/i, /^\d{1,3}(\.\d+)?%$/],
}

// A border, padding or colour value: words, numbers, units, `#hex` and the
// colour functions `rgb()`, `rgba()`, `hsl()` and `hsla()`, nothing else. A
// function name must start the word, so no other function gets through, and
// there are no quotes, slashes or backslashes, so no escapes or comments.
// Each step of the group takes one character or one whole colour function,
// which keeps the match linear.
const plainValue = [
  /^(?=[^]{1,200}$)(?:[#\w\s.,%+-]|(?<![\w-])(?:rgba?|hsla?)\([\d\s.,%]*\))+$/i,
]

// Tables keep what pasted Word tables use to look the way they do: alignment,
// bounded sizes, borders, padding and a background colour, which Word writes
// as the `background` shorthand. Every other property goes.
const tableStyles: Record<string, RegExp[]> = {
  'text-align': [/^(left|right|center|justify)$/i],
  'vertical-align': [/^(top|middle|bottom|baseline)$/i],
  ...boundedWidth,
  height: boundedWidth.width,
  background: plainValue,
  'background-color': plainValue,
  ...Object.fromEntries(
    [
      'border',
      'border-top',
      'border-right',
      'border-bottom',
      'border-left',
      'border-width',
      'border-style',
      'border-color',
      'border-collapse',
      'border-spacing',
      'padding',
      'padding-top',
      'padding-right',
      'padding-bottom',
      'padding-left',
    ].map((property) => [property, plainValue]),
  ),
}

// Tags that keep `style`; every other tag loses it in the transform. Every tag
// here needs an `allowedStyles` entry: sanitize-html passes a style through
// unfiltered when its tag has none, so a tag here without one keeps any style
// at all. An entry for a tag outside the set never runs (`div` today).
const allowStyleOn = new Set(['p', 'table', 'tr', 'td', 'th', 'ol', 'ul'])

/**
 * Keeps styles on the tags that may carry them and unquotes legacy style values.
 * With `convertSubSerial`, an `advertSubSerial` row becomes a centred
 * paragraph, which suits the editor and the diff but not showing the advert as
 * stored.
 */
const styleTransform =
  ({
    convertSubSerial,
  }: {
    convertSubSerial: boolean
  }): sanitizeHtml.Transformer =>
  (tagName, attribs) => {
    if (!allowStyleOn.has(tagName)) delete attribs.style

    if (attribs.style) {
      attribs.style = normalizeStyle(attribs.style)
    }

    if (convertSubSerial && /\badvertSubSerial\b/.test(attribs.class || '')) {
      const { class: _drop, ...rest } = attribs
      return {
        tagName: 'p',
        attribs: { ...rest, style: ensureTextAlignCenter(rest.style) },
      }
    }

    return { tagName, attribs }
  }

const baseOptions: sanitizeHtml.IOptions = {
  allowedTags: [
    'div',
    'p',
    'span',
    'br',
    'hr',
    'b',
    'strong',
    'i',
    'em',
    'u',
    's',
    'sub',
    'sup',
    'code',
    'pre',
    'blockquote',
    'ul',
    'ol',
    'li',
    'h1',
    'h2',
    'h3',
    'h4',
    'h5',
    'h6',
    'a',
    'img',
    'table',
    'thead',
    'tbody',
    'tfoot',
    'tr',
    'th',
    'td',
  ],
  disallowedTagsMode: 'discard',
  // Defaults, plus <title>: disallowed tags are discarded but their text is
  // kept, so a full Word-exported document would otherwise leak its <title>
  // text in as the first line of content.
  nonTextTags: ['script', 'style', 'textarea', 'option', 'title'],
  allowedAttributes: {
    a: ['href', 'name', 'target', 'rel'],
    img: ['src', 'alt', 'width', 'height', 'id', 'class', 'title'],
    p: ['style', 'align', 'id', 'class', 'title'],
    div: ['style', 'align', 'id', 'class', 'title'],
    table: ['style', 'align', 'id', 'class', 'title'],
    tr: ['style', 'align', 'id', 'class', 'title'],
    td: ['style', 'align', 'id', 'class', 'title', 'rowspan', 'colspan'],
    th: ['style', 'align', 'id', 'class', 'title', 'rowspan', 'colspan'],
    ul: ['style', 'id', 'class', 'title'],
    ol: ['start', 'type', 'style', 'id', 'class', 'title'],
    '*': ['id', 'class', 'title'],
  },
  allowedSchemes: ['http', 'https', 'mailto', 'tel', 'data'],
  allowedStyles: {
    p: { 'text-align': [/^(left|right|center|justify)$/i] },
    div: { 'text-align': [/^(left|right|center|justify)$/i] },
    ol: {
      'list-style-type': [
        /^(decimal|lower-alpha|upper-alpha|lower-roman|upper-roman)$/i,
      ],
    },
    ul: {
      'list-style-type': [/^(disc|circle|square)$/i],
    },
    table: tableStyles,
    tr: tableStyles,
    td: tableStyles,
    th: tableStyles,
  },
  transformTags: {
    '*': styleTransform({ convertSubSerial: true }),
    body: 'div',
    meta: '',
  },
}

const removeStyleAttributes = (input: string) => {
  // Remove all style="..." attributes using regex
  return input.replace(/\sstyle=("|').*?("|')/gi, '')
}

export const simpleSanitize = (html: string) => {
  return sanitizeHtml(html, baseOptions)
}

/**
 * For showing stored HTML inside the page itself, where it shares the DOM with
 * the app. Stricter than `simpleSanitize`:
 * - styles keep alignment, list types and bounded table widths, so no
 *   positioning and no `url()`;
 * - classes are limited to the content classes the editor styling targets, so
 *   stored HTML can't borrow the app's global ones (`editorV2.css` has fixed
 *   positioned classes);
 * - `id` and `name` are dropped, so stored HTML can't collide with the app's;
 * - links keep only `_self`/`_blank` targets and use `noopener noreferrer`;
 * - `data:` is allowed on images only. Remote images still load, as they did
 *   in the editor.
 */
const displayOptions: sanitizeHtml.IOptions = {
  ...baseOptions,
  allowedAttributes: Object.fromEntries(
    Object.entries(baseOptions.allowedAttributes || {}).map(([tag, attrs]) => [
      tag,
      attrs.filter((attr) => attr !== 'id' && attr !== 'name'),
    ]),
  ),
  allowedClasses: {
    '*': [
      'layout',
      'indented',
      'footnote',
      'footnote-reference',
      'footnote__marker',
      'appendix__title',
      'section__title',
      'section__name',
      'chapter__title',
      'chapter__name',
      'subchapter__title',
      'subchapter__name',
      'article__title',
      'article__title--provisional',
      'article__name',
      'doc__title',
      'Dags',
      'FHUndirskr',
      'Undirritun',
    ],
  },
  allowedSchemes: ['http', 'https', 'mailto', 'tel'],
  allowedSchemesByTag: { img: ['http', 'https', 'data'] },
  transformTags: {
    ...baseOptions.transformTags,
    a: (tagName, attribs) => {
      const target = attribs.target?.toLowerCase()
      if (target === '_self' || target === '_blank') {
        attribs.target = target
      } else {
        delete attribs.target
      }
      return {
        tagName,
        attribs: { ...attribs, rel: 'noopener noreferrer' },
      }
    },
  },
  allowedStyles: {
    ...baseOptions.allowedStyles,
    '*': {
      'text-align': [/^(left|right|center|justify)$/i],
      'vertical-align': [/^(top|middle|bottom|baseline)$/i],
    },
    table: boundedWidth,
    tr: {},
    td: boundedWidth,
    th: boundedWidth,
  },
}

export const sanitizeForDisplay = (html: string) => {
  return sanitizeHtml(html, displayOptions)
}

const tableLayoutAttributes = ['width', 'height', 'valign', 'align']

/**
 * Like `sanitizeForDisplay`, for an Official Journal advert as stored: the
 * same limits on styles, links, `id`/`name` and `data:`, but its tables are
 * kept as they are. Legacy adverts lay out in tables, so this keeps
 * `<colgroup>`/`<col>`, the table layout attributes (`border`, `cellpadding`,
 * `valign`, `width`, …) and the advert classes the display styles target
 * (`advertText`, `advertType`, `advertSubSerial`). Unlike `simpleSanitize`, it
 * leaves `advertSubSerial` rows in place rather than turning them into
 * paragraphs.
 */
const advertDisplayOptions: sanitizeHtml.IOptions = {
  ...displayOptions,
  allowedTags: [
    ...(baseOptions.allowedTags || []),
    'colgroup',
    'col',
    'caption',
  ],
  allowedAttributes: {
    ...displayOptions.allowedAttributes,
    table: [
      ...(displayOptions.allowedAttributes || {}).table,
      'border',
      'cellpadding',
      'cellspacing',
      'width',
      'height',
    ],
    tr: [
      ...(displayOptions.allowedAttributes || {}).tr,
      ...tableLayoutAttributes,
    ],
    td: [
      ...(displayOptions.allowedAttributes || {}).td,
      ...tableLayoutAttributes,
    ],
    th: [
      ...(displayOptions.allowedAttributes || {}).th,
      ...tableLayoutAttributes,
    ],
    colgroup: ['span', 'width'],
    col: ['span', 'width'],
  },
  allowedClasses: {
    '*': [
      ...((displayOptions.allowedClasses || {})['*'] as Array<string>),
      'advertText',
      'advertType',
      'advertSubSerial',
    ],
  },
  transformTags: {
    ...displayOptions.transformTags,
    '*': styleTransform({ convertSubSerial: false }),
  },
}

const margin =
  '(?:-\\d{1,2}(?:\\.\\d+)?(?:px|pt)?|\\d{1,3}(?:\\.\\d+)?(?:px|pt|em|rem|%)?|auto)'
const marginValue = [new RegExp(`^${margin}$`, 'i')]

// What published adverts and the signature template write. Every value is
// matched in full, so nothing here can position an element or load a file.
const advertStyles: Record<string, Array<RegExp>> = {
  'text-align': [/^(left|right|center|justify)$/i],
  'vertical-align': [/^(top|middle|bottom|baseline)$/i],
  margin: [new RegExp(`^${margin}(?: ${margin}){0,3}$`, 'i')],
  'margin-top': marginValue,
  'margin-right': marginValue,
  'margin-bottom': marginValue,
  'margin-left': marginValue,
  'text-indent': marginValue,
  'text-decoration': [/^(none|underline|overline|line-through)$/i],
  color: plainValue,
  'font-family': [/^[\w\s,'"-]{1,200}$/],
  'font-size': [
    /^\d{1,2}(\.\d+)?(px|pt)$/i,
    /^\d{1,3}(\.\d+)?%$/,
    /^(xx-small|x-small|small|medium|large|x-large)$/i,
  ],
  'font-style': [/^(normal|italic|oblique)$/i],
  'font-variant': [/^(normal|small-caps)$/i],
  'font-weight': [/^(normal|bold|[1-9]00)$/i],
}

const advertAttributes = [
  ...['class', 'title', 'lang', 'dir', 'style'],
  ...['align', 'valign', 'width', 'height', 'bgcolor'],
]

/**
 * Adds to `advertDisplayOptions` what the signature template writes and what
 * published adverts use to look the way they do: signature columns, the class
 * that hides a signature date, indents, text formatting, and table borders and
 * colours. Positioning, `url()`, `id`, `name` and other classes stay out.
 */
const storedAdvertOptions: sanitizeHtml.IOptions = {
  ...advertDisplayOptions,
  allowedTags: [
    ...(advertDisplayOptions.allowedTags || []),
    ...['section', 'center', 'dir', 'dl', 'dt', 'dd'],
    ...['font', 'big', 'small', 'strike', 'ins', 'del', 'nobr'],
  ],
  // The text inside these is never text for the reader.
  nonTextTags: [...(baseOptions.nonTextTags || []), 'noscript'],
  allowedAttributes: {
    ...advertDisplayOptions.allowedAttributes,
    '*': advertAttributes,
    br: ['clear'],
    font: ['size', 'face', 'color'],
    hr: ['size', 'noshade', 'color'],
    img: ['src', 'alt', 'border', 'hspace', 'vspace'],
    li: ['type', 'value'],
    ul: ['type'],
    table: [
      ...['border', 'bordercolor', 'cellpadding', 'cellspacing'],
      ...['frame', 'rules'],
    ],
    td: ['colspan', 'rowspan', 'nowrap', 'scope'],
    th: ['colspan', 'rowspan', 'nowrap', 'scope'],
  },
  allowedClasses: {
    '*': [
      ...((advertDisplayOptions.allowedClasses || {})['*'] as Array<string>),
      'signature',
      'signature__date',
      'signature__content',
      'signature__member',
      'additional_member_wrapper',
      'additional_signature_member',
      // The title that the staff web puts above a published advert
      'compare-title',
    ],
  },
  // Every tag may carry a style here, because `*` below filters them all.
  transformTags: {
    ...advertDisplayOptions.transformTags,
    '*': (tagName, attribs) => ({
      tagName,
      attribs: attribs.style
        ? {
            ...attribs,
            // Older adverts write property names in capitals
            style: normalizeStyle(attribs.style).replace(
              /(^|;)([^:;]*)(?=:)/g,
              (name) => name.toLowerCase(),
            ),
          }
        : attribs,
    }),
  },
  allowedStyles: {
    ...baseOptions.allowedStyles,
    '*': advertStyles,
    div: {
      display: [/^(block|grid)$/i],
      'grid-template-columns': [/^1fr( 1fr){0,2}$/i],
    },
  },
}

export const sanitizeAdvertForDisplay = (html: string) => {
  return sanitizeHtml(html, storedAdvertOptions)
}

/**
 * For a stored change to a regulation: what an advert may contain, and the
 * marks of the differ (`DIFF_CLASSES` and `data-diff` in
 * `@dmr.is/regulations-tools`).
 */
const regulationDiffOptions: sanitizeHtml.IOptions = {
  ...storedAdvertOptions,
  allowedAttributes: {
    ...storedAdvertOptions.allowedAttributes,
    '*': [...advertAttributes, 'data-diff'],
  },
  allowedClasses: {
    '*': [
      ...((storedAdvertOptions.allowedClasses || {})['*'] as Array<string>),
      ...['diffins', 'diffdel', 'diffmod', 'diffmove', 'mod'],
    ],
  },
  allowedStyles: {
    ...storedAdvertOptions.allowedStyles,
    '*': {
      ...advertStyles,
      display: [/^table$/i],
      width: [...boundedWidth.width, /^auto$/i],
    },
  },
}

export const sanitizeRegulationDiffForDisplay = (html: string) => {
  return sanitizeHtml(html, regulationDiffOptions)
}

export function cleanLegacyHtml(input: string): string {
  const src = despaceIfSpacedOut(input ?? '')

  // If there's a real <body> ANYWHERE, use only body innerHTML, sanitize, wrap in <div>
  const { inner } = extractBodyInnerDom(src)
  if (inner !== null) {
    const cleaned = sanitizeHtml(inner, baseOptions)
    return cleaned.replace(/\r?\n/g, '') // strip newlines
  }

  // Otherwise, rewrite ONLY root-level tables (nested tables remain), then sanitize
  const pre = rewriteRootTablesOnly(src)
  const cleaned = sanitizeHtml(pre, baseOptions)
  return cleaned.replace(/\r?\n/g, '') // strip newlines
}

export function cleanLegalGazetteLegacyHtml(html: string): string {
  const src = sanitizeHtml(html, baseOptions)
  const cleaned = removeStyleAttributes(src)
  return cleaned
}

export default cleanLegacyHtml
