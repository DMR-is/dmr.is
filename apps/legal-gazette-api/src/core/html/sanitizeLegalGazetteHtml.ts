import render from 'dom-serializer'
import { type ChildNode, Element, isTag, isText } from 'domhandler'
import { findAll, findOne } from 'domutils'
import { parseDocument } from 'htmlparser2'
import sanitizeHtml from 'sanitize-html'

const ALIGNMENTS = /^(left|right|center|justify)$/i
const VERTICAL_ALIGNMENTS = /^(top|middle|bottom)$/i
// A plain length: no calc(), var() or anything else a browser evaluates.
const LENGTH = /^\d+(\.\d+)?(px|%|pt|em|rem)$/i
const TEXT_ALIGN = { 'text-align': [ALIGNMENTS] }
const WIDTH = { width: [LENGTH] }
const CELL_STYLES = {
  ...TEXT_ALIGN,
  ...WIDTH,
  'vertical-align': [VERTICAL_ALIGNMENTS],
}

const ALIGNABLE_BLOCKS = ['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6']
const CELLS = ['td', 'th']

const BLOCK_TAGS = new Set([
  ...ALIGNABLE_BLOCKS,
  ...CELLS,
  'div',
  'blockquote',
  'pre',
  'hr',
  'ul',
  'ol',
  'li',
  'table',
  'thead',
  'tbody',
  'tfoot',
  'tr',
])

const isBlock = (node: ChildNode): boolean =>
  isTag(node) && BLOCK_TAGS.has(node.name.toLowerCase())

/**
 * A block, or an inline element with a block inside it, such as Word's
 * `<span><p>…</p></span>`. Wrapping either in a `<p>` would nest paragraphs.
 */
const holdsBlock = (node: ChildNode): boolean =>
  isBlock(node) || (isTag(node) && !!findOne(isBlock, node.children))

/**
 * Wraps each run of loose inline content among a div's children in a `<p>`,
 * so that unwrapping the div does not run that text into its neighbours:
 * `<div><p>A</p>100</div><div>200</div>` would otherwise become "100200".
 * Whitespace-only runs are left alone.
 */
const wrapInlineRuns = (div: Element): void => {
  const children: ChildNode[] = []
  let run: ChildNode[] = []
  const flush = () => {
    if (run.some((node) => !isText(node) || node.data.trim() !== '')) {
      const p = new Element('p', {}, run)
      p.parent = div
      for (const node of run) node.parent = p
      children.push(p)
    } else {
      children.push(...run)
    }
    run = []
  }
  for (const child of div.children) {
    if (holdsBlock(child)) {
      flush()
      children.push(child)
    } else {
      run.push(child)
    }
  }
  flush()
  children.forEach((node, i) => {
    node.prev = children[i - 1] ?? null
    node.next = children[i + 1] ?? null
  })
  div.children = children
}

/**
 * Word and Google Docs wrap text in `<div>`, which the editor cannot hold.
 * A div that holds only inline content stands for a paragraph and becomes
 * one; unwrapping it instead would run its text into the next block. A div
 * that wraps other blocks (Word's `WordSection1`) is just a container and is
 * unwrapped by the sanitizer, since a `<p>` cannot contain blocks; any loose
 * text beside those blocks gets a paragraph of its own first.
 */
const divsToParagraphs = (html: string): string => {
  // Entities stay encoded through this pass, so typed text such as "&lt;b&gt;"
  // is not turned into markup before the sanitizer sees it.
  const doc = parseDocument(html, { decodeEntities: false })
  const divs = findAll(
    (node) => node.name.toLowerCase() === 'div',
    doc.children,
  )
  for (const div of divs) {
    if (findOne(isBlock, div.children)) wrapInlineRuns(div)
    else div.name = 'p'
  }
  return render(doc, { decodeEntities: false })
}

/** A legacy presentational attribute and the style property it stands for. */
interface LegacyAttribute {
  property: string
  /** The style value for the attribute's value, or undefined to drop it. */
  toValue: (value: string) => string | undefined
}

const ALIGN: LegacyAttribute = {
  property: 'text-align',
  toValue: (value) => (ALIGNMENTS.test(value) ? value : undefined),
}
const VALIGN: LegacyAttribute = {
  property: 'vertical-align',
  toValue: (value) => (VERTICAL_ALIGNMENTS.test(value) ? value : undefined),
}
const WIDTH_ATTRIBUTE: LegacyAttribute = {
  property: 'width',
  // HTML's width attribute counts pixels when it has no unit.
  toValue: (value) => {
    const length = /^\d+(\.\d+)?$/.test(value) ? `${value}px` : value
    return LENGTH.test(length) ? length : undefined
  },
}

/**
 * Moves legacy attributes such as `align`, `valign` and `width` into the
 * inline style the editor writes. Without this an old `<p align="center">` or
 * `<td valign="top" width="200">` would lose its layout, because only `style`
 * is an allowed attribute. A property the style already sets wins over the
 * attribute.
 */
const legacyAttributesToStyle =
  (legacy: Record<string, LegacyAttribute>): sanitizeHtml.Transformer =>
  (tagName, attribs) => {
    const rest = { ...attribs }
    const style = rest.style?.trim() ?? ''
    const declarations: Array<string> = []
    for (const [attribute, { property, toValue }] of Object.entries(legacy)) {
      const raw = rest[attribute]
      delete rest[attribute]
      const value = raw && toValue(raw.trim().toLowerCase())
      const alreadySet = new RegExp(`(^|;)\\s*${property}\\s*:`, 'i')
      if (value && !alreadySet.test(style)) {
        declarations.push(`${property}: ${value}`)
      }
    }
    if (declarations.length === 0) return { tagName, attribs: rest }
    return {
      tagName,
      attribs: {
        ...rest,
        style: [style.replace(/;$/, ''), ...declarations]
          .filter(Boolean)
          .join('; '),
      },
    }
  }

/**
 * What a Legal Gazette advert body may contain once it is stored: what the
 * editor can produce, and nothing that could run in a reader's browser.
 *
 * Advert HTML is rendered through dangerouslySetInnerHTML in the admin, on the
 * public web and into the PDF. The allow-list mirrors what EditorV2
 * (`@dmr.is/regulations-tools`) holds without loss: text pasted from Word or
 * Google Docs arrives full of `<span style>`, colours and fonts that the
 * editor warns about and drops on the next save anyway.
 *
 * Deliberately narrower than the editor:
 * - no `<img>`: Legal Gazette has no upload, so an image can only be a
 *   remote URL or a data URI that came in with a paste
 * - no `id`, `data-autogenerated` or `class`, except the table-style classes
 *   from the editor's table menu: the rest is regulation markup
 * - inline styles are limited to alignment, the only styling the Legal
 *   Gazette toolbar offers, and table cell and column widths, which the
 *   editor keeps in stored content, so that saving an advert does not change
 *   how its tables are laid out
 *
 * Disallowed tags are unwrapped and their text kept, except the ones whose
 * content is never reader text, which are dropped with their content.
 */
const OPTIONS: sanitizeHtml.IOptions = {
  allowedTags: [
    ...ALIGNABLE_BLOCKS,
    'br',
    'blockquote',
    'hr',
    'strong',
    'b',
    'em',
    'i',
    'u',
    's',
    'sub',
    'sup',
    'ol',
    'ul',
    'li',
    'a',
    'table',
    'thead',
    'tbody',
    'tfoot',
    'tr',
    ...CELLS,
    'colgroup',
    'col',
  ],
  selfClosing: [...sanitizeHtml.defaults.selfClosing, 'col'],
  disallowedTagsMode: 'discard',
  nonTextTags: ['script', 'style', 'textarea', 'option', 'title', 'noscript'],
  allowedAttributes: {
    ...Object.fromEntries(ALIGNABLE_BLOCKS.map((tag) => [tag, ['style']])),
    ...Object.fromEntries(
      CELLS.map((tag) => [tag, ['style', 'colspan', 'rowspan']]),
    ),
    colgroup: ['span'],
    col: ['span', 'style'],
    ol: ['start', 'type'],
    li: ['value'],
    a: ['href', 'target', 'rel'],
  },
  // The table styles in the editor's table menu: borderless layout, and a
  // list laid out as a table. Any other class is dropped.
  allowedClasses: { table: ['layout', 'layout--list'] },
  allowedStyles: {
    ...Object.fromEntries(ALIGNABLE_BLOCKS.map((tag) => [tag, TEXT_ALIGN])),
    ...Object.fromEntries(CELLS.map((tag) => [tag, CELL_STYLES])),
    col: WIDTH,
  },
  allowedSchemes: ['http', 'https', 'mailto', 'tel'],
  allowedSchemesAppliedToAttributes: ['href'],
  allowProtocolRelative: false,
  transformTags: {
    ...Object.fromEntries(
      ALIGNABLE_BLOCKS.map((tag) => [
        tag,
        legacyAttributesToStyle({ align: ALIGN }),
      ]),
    ),
    ...Object.fromEntries(
      CELLS.map((tag) => [
        tag,
        legacyAttributesToStyle({
          align: ALIGN,
          valign: VALIGN,
          width: WIDTH_ATTRIBUTE,
        }),
      ]),
    ),
    col: legacyAttributesToStyle({ width: WIDTH_ATTRIBUTE }),
    // An explicit item number, as in a list that continues "7., 8." after a
    // break. Only a whole number is kept.
    li: (tagName, attribs) => {
      const { value, ...rest } = attribs
      return {
        tagName,
        attribs: /^-?\d+$/.test(value?.trim() ?? '')
          ? { ...rest, value: value.trim() }
          : rest,
      }
    },
    a: (tagName, attribs) => {
      if (attribs.target !== '_blank') {
        const { target: _target, rel: _rel, ...rest } = attribs
        return { tagName, attribs: rest }
      }
      return { tagName, attribs: { ...attribs, rel: 'noopener noreferrer' } }
    },
  },
}

/**
 * Cleans the body of a Legal Gazette advert before it is stored, whether it
 * is a new submission or an edit. Null and undefined pass through unchanged.
 */
export function sanitizeLegalGazetteHtml<T extends string | null | undefined>(
  html: T,
): T {
  if (typeof html !== 'string' || html === '') return html
  return sanitizeHtml(divsToParagraphs(html), OPTIONS) as T
}
