import { sanitizeAdvertPdfHtml } from './sanitizeAdvertPdfHtml'

/** Markup that comes out as it went in. */
const expectKept = (html: string) =>
  expect(sanitizeAdvertPdfHtml(html)).toBe(html)

describe('sanitizeAdvertPdfHtml', () => {
  it('keeps the columns and spacing of a signature', () => {
    expectKept(
      '<div class="signature" style="margin-bottom:1.5em">' +
        '<p align="center"><em>Ráðuneytið <span class="signature__date">2. mars 2026.</span></em></p>' +
        '<div class="signature__content" style="display:grid;grid-template-columns:1fr 1fr 1fr;row-gap:1.5em">' +
        '<div class="signature__member"><p align="center" style="margin-bottom:0"><strong>Jón</strong></p></div>' +
        '</div></div>',
    )
  })

  it('keeps the sections of additions', () => {
    expectKept(
      '<section class="appendix"><h2 class="appendix__title">Viðauki</h2><div class="appendix__text"><p>Texti</p></div></section>',
    )
  })

  it('keeps the layout of older tables', () => {
    expectKept(
      '<table width="520" border="1" cellpadding="2" cellspacing="0" align="center"><tbody><tr>' +
        '<td valign="top" width="25%" colspan="2" nowrap="nowrap" style="width:25%;padding-left:4px;background-color:rgb(230, 230, 230)">1</td>' +
        '</tr></tbody></table>',
    )
  })

  it('keeps a table inside its paragraph', () => {
    expectKept(
      '<p align="center"><table><tbody><tr><td>1</td></tr></tbody></table></p><p>a</p>',
    )
  })

  it('keeps the cells of a table together when one has a stray end tag', () => {
    const cells = (first: string) =>
      `<p>a<table><tbody><tr><td>${first}</td><td>2</td></tr></tbody></table></p>`

    expect(sanitizeAdvertPdfHtml(cells('1</p>'))).toBe(cells('1<p></p>'))
    expect(sanitizeAdvertPdfHtml(cells('<p>1<div>b</div></p>'))).toBe(
      cells('<p>1</p><div>b</div><p></p>'),
    )
    expectKept(cells('<p>1</p><p>b</p>'))
    for (const first of [
      '<p>1<a name="x"><a href="#y">z</a><div>b</div></p>',
      '<p>1<embed><div>b</div></p>',
      '1<!-- <p> --></p>',
    ]) {
      expect(sanitizeAdvertPdfHtml(cells(first))).toMatch(
        /<\/td><td>2<\/td><\/tr><\/tbody><\/table><\/p>$/,
      )
    }
  })

  it('reads a table in a comment or an attribute as text', () => {
    expect(sanitizeAdvertPdfHtml('<p>x<!-- <table> --></p><p>y</p>')).toBe(
      '<p>x</p><p>y</p>',
    )
    expect(
      sanitizeAdvertPdfHtml('<p><img alt="<table>" /></p><p>y</p>'),
    ).toBe('<p><img alt="&lt;table&gt;" /></p><p>y</p>')
  })

  it('keeps the text of deeply nested markup', () => {
    expect(sanitizeAdvertPdfHtml(`${'<div>'.repeat(20_000)}a`)).toContain('a')
  })

  it('keeps page breaks, border sides and table rules', () => {
    expectKept('<br style="page-break-before:always" />')
    expectKept(
      '<table rules="all"><tbody><tr><td style="border-bottom-width:1pt;border-left-style:solid">1</td></tr></tbody></table>',
    )
    expectKept('<p style="font:12pt/14pt serif">a</p>')
  })

  it('keeps text styles', () => {
    expectKept(
      '<p style="text-indent:-14.2pt;margin-left:63.8pt;font-style:italic">a <span style="font-variant:small-caps;color:#1a171c;text-decoration:underline">b</span></p>',
    )
  })

  it('reads style names in any case', () => {
    expect(
      sanitizeAdvertPdfHtml('<p style="TEXT-ALIGN: center">a</p>'),
    ).toBe('<p style="text-align:center">a</p>')
  })

  it('keeps the other styles when one is malformed', () => {
    expect(
      sanitizeAdvertPdfHtml(
        '<p style="text-align:center;layout-grid-mode:line;:;margin-left:30px">a</p>',
      ),
    ).toBe('<p style="text-align:center;margin-left:30px">a</p>')
  })

  it('keeps inline images and loads other images over https', () => {
    expectKept('<img src="data:image/png;base64,iVBORw0KGgo=" alt="Kort" />')
    expect(
      sanitizeAdvertPdfHtml(
        '<img src="http://adverts.stjornartidindi.is/a.png" width="80" />',
      ),
    ).toBe('<img src="https://adverts.stjornartidindi.is/a.png" width="80" />')
  })

  it('keeps text as it is', () => {
    expectKept('<p>Lög &amp; reglur &lt;1&gt;</p>')
  })

  it('gives an empty string when there is no value', () => {
    expect(sanitizeAdvertPdfHtml(undefined)).toBe('')
    expect(sanitizeAdvertPdfHtml(null)).toBe('')
  })
})
