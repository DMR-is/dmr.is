import { HTMLText } from '../routes/types'
import { sanitizeRegulationHtml } from './sanitizeRegulationHtml'

const clean = (html: string) => sanitizeRegulationHtml(html as HTMLText)

describe('sanitizeRegulationHtml', () => {
  it.each([
    '<h3 class="article__title" id="a1">1. gr. <em class="article__name">Gildissvið.</em></h3>',
    '<h1>A</h1><h2 class="chapter__title" align="center">B</h2><h4>C</h4><h5>D</h5><h6>E</h6>',
    '<p align="right">Texti<br />með <strong>s</strong><u>u</u><s>s</s><sup class="footnote__marker">1</sup><sub>2</sub></p><hr />',
    '<ol type="a" start="3"><li value="5">A</li></ol><ul type="square"><li>B</li></ul>',
    '<table class="layout" border="1"><colgroup><col /><col /></colgroup><thead><tr><th scope="col">A</th></tr></thead><tbody><tr><td colspan="2" rowspan="3" align="center">B</td></tr></tbody></table>',
    '<blockquote><p>Tilvitnun</p></blockquote>',
    '<section class="appendix"><p>Viðauki</p></section>',
    '<p>a<span data-legacy-indenter>\u00a0\u00a0</span>b <font>c</font></p>',
  ])('keeps the markup of regulations: %s', (html) => {
    expect(clean(html)).toBe(html)
  })

  it.each([
    'margin-left:45pt;text-indent:-1.2cm',
    'margin-left:2.5em',
    'text-align:center',
    'border-collapse:collapse;width:100%',
    'display:table;margin-left:auto;margin-right:auto',
  ])('keeps the style %s', (style) => {
    const html = `<p style="${style}">x</p>`
    expect(clean(html)).toBe(html)
  })

  it('keeps the marks of a diff', () => {
    const html =
      '<p data-diff="modify" data-diff-change="text">a <del class="diffmod">b</del><ins class="diffmod">c</ins></p><hr data-diff="insert" />'
    expect(clean(html)).toBe(html)
  })

  it.each([
    'https://island.is/reglugerdir',
    'http://example.is/',
    'mailto:postur@example.is',
    '#kafli-1',
    '/reglugerdir/nr/0001-2020',
  ])('keeps a link to %s', (href) => {
    const html = `<a href="${href}">x</a>`
    expect(clean(html)).toBe(html)
  })

  it.each([
    'https://files.reglugerd.is/a.png',
    'data:image/png;base64,iVBORw0KGgo=',
  ])('keeps an image from %s', (src) => {
    const html = `<img src="${src}" alt="Mynd" width="10" height="20" />`
    expect(clean(html)).toBe(html)
  })

  it('loads an image over https', () => {
    expect(clean('<img src="http://example.is/a.png" />')).toBe(
      '<img src="https://example.is/a.png" />',
    )
  })

  it('keeps an image without its address when the address is relative', () => {
    expect(clean('<img src="../upload/a.png" alt="Mynd" />')).toBe(
      '<img alt="Mynd" />',
    )
  })

  it('keeps the text of an element that regulations do not use', () => {
    expect(clean('<p><button>Texti</button> &amp; 1 &lt; 2</p>')).toBe(
      '<p>Texti &amp; 1 &lt; 2</p>',
    )
  })

  it('drops attributes and styles that regulations do not use', () => {
    expect(clean('<p title="x" style="color:red">a</p>')).toBe('<p>a</p>')
  })
})
