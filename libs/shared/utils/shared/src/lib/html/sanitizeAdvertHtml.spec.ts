import { sanitizeAdvertHtml } from './sanitizeAdvertHtml'

/** Markup that comes out as it went in. */
const expectKept = (html: string) => expect(sanitizeAdvertHtml(html)).toBe(html)

describe('sanitizeAdvertHtml', () => {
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

  it.each([
    '1</p>',
    '<p>1<div>b</div></p>',
    '<p>1<a name="x"><a href="#y">z</a><div>b</div></p>',
    '<p>1<embed><div>b</div></p>',
    '1<!-- <p> --></p>',
  ])('keeps the cells of a table together around %s', (cell) => {
    expect(
      sanitizeAdvertHtml(
        `<p>a<table><tbody><tr><td>${cell}</td><td>2</td></tr></tbody></table></p>`,
      ),
    ).toMatch(/<\/td><td>2<\/td><\/tr><\/tbody><\/table>/)
  })

  it('leaves a paragraph around cells as it is', () => {
    expectKept(
      '<table><tbody><p style="text-align:center"><td>1</td></p></tbody></table>',
    )
  })

  it('reads a table in a comment as a comment', () => {
    expect(sanitizeAdvertHtml('<p>x<!-- <table> --></p><p>y</p>')).toBe(
      '<p>x</p><p>y</p>',
    )
  })

  it('keeps the text of deeply nested markup', () => {
    expect(sanitizeAdvertHtml(`${'<div>'.repeat(20_000)}a`)).toContain('a')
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
    expect(sanitizeAdvertHtml('<p style="TEXT-ALIGN: center">a</p>')).toBe(
      '<p style="text-align: center">a</p>',
    )
  })

  it('keeps styles as they are written', () => {
    expectKept(
      '<ol style="display: table; margin-left: auto; margin-right: auto;"><li>a</li></ol>',
    )
    expectKept('<p style="margin-bottom: 1.5em;" align="center">a</p>')
  })

  it('keeps the other styles when one is malformed', () => {
    expect(
      sanitizeAdvertHtml(
        '<p style="text-align:center;layout-grid-mode:line;:;margin-left:30px">a</p>',
      ),
    ).toBe('<p style="text-align:center;margin-left:30px">a</p>')
  })

  it('keeps inline images and loads other images over https', () => {
    expectKept('<img src="data:image/png;base64,iVBORw0KGgo=" alt="Kort" />')
    expect(
      sanitizeAdvertHtml(
        '<img src="http://adverts.stjornartidindi.is/a.png" width="80" />',
      ),
    ).toBe('<img src="https://adverts.stjornartidindi.is/a.png" width="80" />')
  })

  it('keeps text as it is', () => {
    expectKept('<p>Lög &amp; reglur &lt;1&gt;</p>')
  })

  it('gives an empty string when there is no value', () => {
    expect(sanitizeAdvertHtml(undefined)).toBe('')
    expect(sanitizeAdvertHtml(null)).toBe('')
  })
})
