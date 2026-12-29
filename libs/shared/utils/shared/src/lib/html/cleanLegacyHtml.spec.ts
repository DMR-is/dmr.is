import {
  cleanLegacyHtml,
  sanitizeAdvertForDisplay,
  sanitizeForDisplay,
  sanitizeRegulationDiffForDisplay,
  simpleSanitize,
} from './cleanLegacyHtml'

const wordDocument = [
  '<html xmlns:o="urn:schemas-microsoft-com:office:office">',
  '<head><meta charset="utf-8"><title>Auglýsing nr. 123/2025</title>',
  '<style>p{margin:0}</style></head>',
  '<body><p>Fyrsta málsgrein.</p></body></html>',
].join('')

describe('simpleSanitize', () => {
  it('drops <title> text instead of leaking it into the content', () => {
    const result = simpleSanitize(wordDocument)
    expect(result).not.toContain('Auglýsing nr. 123/2025')
    expect(result).toContain('<p>Fyrsta málsgrein.</p>')
  })

  it('leaves fragment markup, including root-level tables, untouched', () => {
    const fragment = '<p>Halló</p><table><tr><td>a</td></tr></table>'
    expect(simpleSanitize(fragment)).toBe(fragment)
  })

  it('drops positioning, stacking and url() from table styles', () => {
    expect(
      simpleSanitize(
        '<table style="position:fixed;inset:0"><tbody>' +
          '<tr style="position:absolute;top:0">' +
          '<td style="position:fixed;background:url(https://example.com/x.png)">a</td>' +
          '<th style="z-index:9999;background-image:url(https://example.com/y.png)">b</th>' +
          '</tr></tbody></table>',
      ),
    ).toBe('<table><tbody><tr><td>a</td><th>b</th></tr></tbody></table>')
  })

  it('keeps the allowed table styles as written', () => {
    const html =
      '<table style="border-collapse:collapse;width:100%;border:none"><tbody>' +
      '<tr style="height:15pt">' +
      '<td style="width:120pt;border:1px solid #000000;padding:0cm 5.4pt;vertical-align:top;background-color:#D9D9D9;text-align:center">a</td>' +
      '<td style="border-top:none;border-left:solid windowtext 1.0pt;background-color:rgb(242, 242, 242)">b</td>' +
      '</tr></tbody></table>'
    expect(simpleSanitize(html)).toBe(html)
  })

  it("keeps a Word cell's shading and drops its Office-only styles", () => {
    expect(
      simpleSanitize(
        '<table><tbody><tr>' +
          '<td style="width:230.3pt;border:solid windowtext 1.0pt;mso-border-alt:solid windowtext .5pt;background:#D9D9D9;mso-shading:white;padding:0cm 5.4pt 0cm 5.4pt">a</td>' +
          '</tr></tbody></table>',
      ),
    ).toBe(
      '<table><tbody><tr>' +
        '<td style="width:230.3pt;border:solid windowtext 1.0pt;background:#D9D9D9;padding:0cm 5.4pt 0cm 5.4pt">a</td>' +
        '</tr></tbody></table>',
    )
  })

  it.each([
    'background-color:u\\72l(https://example.com/x.png)',
    'background-color:var(--x)',
    'background-color:xrgb(1, 2, 3)',
    'background:linear-gradient(red, blue)',
    'background-color:expression(alert(1))',
    'border:1px solid url(https://example.com/x.png)',
    "border:1px solid 'red'",
    'padding:1px/**/2px',
    'width:10000px',
    'height:1000%',
  ])('drops the table cell style %s', (style) => {
    expect(
      simpleSanitize(
        `<table><tbody><tr><td style="${style}">a</td></tr></tbody></table>`,
      ),
    ).toBe('<table><tbody><tr><td>a</td></tr></tbody></table>')
  })

  it('reads a quoted style with empty declarations', () => {
    expect(
      simpleSanitize(`<p style="&quot; ; text-align : center ;; &quot;">a</p>`),
    ).toBe('<p style="text-align:center">a</p>')
  })

  it('centres a sub serial row whose style has empty declarations', () => {
    expect(
      simpleSanitize(
        '<table><tbody><tr><td>a</td></tr></tbody></table>' +
          `<p class="advertSubSerial" style=";'border:1px solid #000';">b</p>`,
      ),
    ).toBe(
      '<table><tbody><tr><td>a</td></tr></tbody></table>' +
        '<p style="text-align:center">b</p>',
    )
  })

  it('preserves authored link attributes for ingestion', () => {
    const html =
      '<a href="https://example.com" name="section" target="namedWindow" rel="opener">a</a>'
    expect(simpleSanitize(html)).toBe(html)
  })
})

describe('sanitizeForDisplay', () => {
  it('keeps only alignment and width in table styles', () => {
    expect(
      sanitizeForDisplay(
        '<table style="position:fixed;inset:0"><tbody><tr>' +
          '<td style="position:fixed;z-index:9999;background:url(https://example.com/x.png);width:30%;text-align:right;vertical-align:top">a</td>' +
          '</tr></tbody></table>',
      ),
    ).toBe(
      '<table><tbody><tr><td style="width:30%;text-align:right;vertical-align:top">a</td></tr></tbody></table>',
    )
  })

  it('does not take on the table styles ingestion keeps', () => {
    expect(
      sanitizeForDisplay(
        '<table style="border:none;width:100%"><tbody>' +
          '<tr style="height:15pt;text-align:center">' +
          '<td style="border:1px solid #000;padding:0 5.4pt;background-color:#d9d9d9;width:30%">a</td>' +
          '<th style="height:20pt;border-bottom:1px solid #000;vertical-align:top">b</th>' +
          '</tr></tbody></table>',
      ),
    ).toBe(
      '<table style="width:100%"><tbody><tr style="text-align:center">' +
        '<td style="width:30%">a</td><th style="vertical-align:top">b</th>' +
        '</tr></tbody></table>',
    )
  })

  it('keeps width on tables and cells only, up to four digits', () => {
    expect(
      sanitizeForDisplay(
        '<p style="width:50%">a</p><table style="width:9999999px"><tbody><tr>' +
          '<td style="width:120px">b</td></tr></tbody></table>',
      ),
    ).toBe(
      '<p>a</p><table><tbody><tr><td style="width:120px">b</td></tr></tbody></table>',
    )
  })

  it.each(['9999px', '9999pt', '9999', '999%'])(
    'keeps the cell width %s',
    (width) => {
      const html = `<table><tbody><tr><td style="width:${width}">a</td></tr></tbody></table>`
      expect(sanitizeForDisplay(html)).toBe(html)
    },
  )

  it.each(['10000px', '1000%', '20em', '20rem'])(
    'drops the cell width %s',
    (width) => {
      expect(
        sanitizeForDisplay(
          `<table><tbody><tr><td style="width:${width}">a</td></tr></tbody></table>`,
        ),
      ).toBe('<table><tbody><tr><td>a</td></tr></tbody></table>')
    },
  )

  it('keeps only the content classes the editor styling targets', () => {
    expect(
      sanitizeForDisplay(
        '<div class="regtools-dialog--panel">a</div>' +
          '<p class="indented MsoNormal">b</p>' +
          '<p class="Dags">c</p>' +
          '<table class="layout"><tbody><tr><td>d</td></tr></tbody></table>',
      ),
    ).toBe(
      '<div>a</div><p class="indented">b</p><p class="Dags">c</p>' +
        '<table class="layout"><tbody><tr><td>d</td></tr></tbody></table>',
    )
  })

  it('drops id and name', () => {
    expect(
      sanitizeForDisplay('<p id="main">a</p><a name="x" href="#y">b</a>'),
    ).toBe('<p>a</p><a href="#y" rel="noopener noreferrer">b</a>')
  })

  it('replaces authored opener relationships with safe link attributes', () => {
    expect(
      sanitizeForDisplay(
        '<a href="https://example.com" target="_blank" rel="opener">a</a>',
      ),
    ).toBe(
      '<a href="https://example.com" target="_blank" rel="noopener noreferrer">a</a>',
    )
  })

  it.each(['_self', '_blank', '_SELF', '_BLANK'])(
    'allows the supported link target %s',
    (target) => {
      expect(sanitizeForDisplay(`<a href="/x" target="${target}">a</a>`)).toBe(
        `<a href="/x" target="${target.toLowerCase()}" rel="noopener noreferrer">a</a>`,
      )
    },
  )

  it.each(['namedWindow', '_top', '_parent'])(
    'drops the unsupported link target %s',
    (target) => {
      expect(sanitizeForDisplay(`<a href="/x" target="${target}">a</a>`)).toBe(
        '<a href="/x" rel="noopener noreferrer">a</a>',
      )
    },
  )

  it('preserves the existing content transforms in display mode', () => {
    expect(
      sanitizeForDisplay(
        '<div class="advertSubSerial" style="position:fixed">a</div>',
      ),
    ).toBe('<p style="text-align:center">a</p>')
  })

  it('keeps list styles', () => {
    const html = '<ol style="list-style-type:lower-alpha"><li>a</li></ol>'
    expect(sanitizeForDisplay(html)).toBe(html)
  })

  it('allows data: on images only', () => {
    expect(sanitizeForDisplay('<a href="data:text/html,x">a</a>')).toBe(
      '<a rel="noopener noreferrer">a</a>',
    )
    expect(sanitizeForDisplay('<img src="data:image/png;base64,AAAA" />')).toBe(
      '<img src="data:image/png;base64,AAAA" />',
    )
  })

  it('removes javascript: links and event handlers', () => {
    expect(
      sanitizeForDisplay(
        '<a href=" JaVaScRiPt:alert(1)" onclick="x()">a</a><img src="x" onerror="x()" />',
      ),
    ).toBe('<a rel="noopener noreferrer">a</a><img src="x" />')
  })
})

describe('sanitizeAdvertForDisplay', () => {
  it('keeps a legacy advert table as stored', () => {
    const html =
      '<table width="100%" border="0" cellpadding="2" cellspacing="0" class="advertText">' +
      '<colgroup><col width="120" /></colgroup><tbody>' +
      '<tr class="advertType"><td valign="top" align="center" colspan="2" height="20">Auglýsing</td></tr>' +
      '<tr class="advertSubSerial"><td valign="top" width="520">B deild - Útgáfud.: 1. janúar 2020</td></tr>' +
      '</tbody></table>'

    expect(sanitizeAdvertForDisplay(html)).toBe(html)
  })

  it('unwraps the nested document of a legacy advert', () => {
    expect(
      sanitizeAdvertForDisplay(
        '<table><tbody><tr><td><html><body><meta charset="utf-8" /><p>Texti</p></body></html></td></tr></tbody></table>',
      ),
    ).toBe(
      '<table><tbody><tr><td><div><p>Texti</p></div></td></tr></tbody></table>',
    )
  })

  it('keeps the content classes and drops any other', () => {
    expect(
      sanitizeAdvertForDisplay(
        '<h3 class="article__title regtools-dialog">1. gr.</h3><p class="Dags fixed">a</p>',
      ),
    ).toBe('<h3 class="article__title">1. gr.</h3><p class="Dags">a</p>')
  })

  it('applies the same style limits as sanitizeForDisplay', () => {
    expect(
      sanitizeAdvertForDisplay(
        '<table style="position:fixed;inset:0;width:100%"><tbody><tr>' +
          '<td style="z-index:9999;background:url(https://example.com/x.png);text-align:right">a</td>' +
          '</tr></tbody></table>',
      ),
    ).toBe(
      '<table style="width:100%"><tbody><tr><td style="text-align:right">a</td></tr></tbody></table>',
    )
  })

  it('unquotes legacy style values, as sanitizeForDisplay does', () => {
    const html =
      '<p style="&quot;text-align:center&quot;">a</p>' +
      '<table><tbody><tr><td style="\'vertical-align:top\'">b</td></tr></tbody></table>'

    expect(sanitizeAdvertForDisplay(html)).toBe(
      '<p style="text-align:center">a</p>' +
        '<table><tbody><tr><td style="vertical-align:top">b</td></tr></tbody></table>',
    )
    expect(sanitizeAdvertForDisplay(html)).toBe(sanitizeForDisplay(html))
  })

  it('allows data: on images only', () => {
    expect(
      sanitizeAdvertForDisplay(
        '<a href="data:text/html,x">a</a><img src="data:image/png;base64,AAAA" />',
      ),
    ).toBe(
      '<a rel="noopener noreferrer">a</a><img src="data:image/png;base64,AAAA" />',
    )
  })
})

describe('sanitizeAdvertForDisplay with signatures and older adverts', () => {
  const kept = (html: string) =>
    expect(sanitizeAdvertForDisplay(html)).toBe(html)

  it.each(['1fr', '1fr 1fr', '1fr 1fr 1fr'])(
    'keeps the columns of a signature (%s)',
    (columns) => {
      kept(
        '<div class="signature" style="margin-bottom:1.5em">' +
          `<div style="display:grid; grid-template-columns:${columns}" class="signature__content">` +
          '<div class="signature__member">' +
          '<p style="margin-bottom:0" align="center">ráðherra</p>' +
          '<p style="margin-bottom:1.5em" align="center"><strong>Nafn</strong> eftir</p>' +
          '</div></div></div>',
      )
    },
  )

  it('keeps the class that hides the date of a signature', () => {
    kept(
      '<p align="center"><em>Ráðuneytið, <span class="signature__date">1. janúar 2026.</span></em></p>',
    )
  })

  it('keeps the additional text of a signature', () => {
    kept(
      '<div class="additional_member_wrapper"><p align="right" class="additional_signature_member"><em>Viðbót</em></p></div>',
    )
  })

  it('keeps the publication line', () => {
    kept(
      '<p align="center" style="margin-top:1.5em"><strong>B deild</strong></p>',
    )
  })

  it('keeps the title that the comparison adds', () => {
    kept('<h2 class="compare-title">REGLUGERÐ</h2>')
  })

  it.each([
    '<p style="font-style:italic !important; font-weight:bold !important">a</p>',
    '<p style="margin-left:-15px">a</p>',
    '<span style="text-decoration:underline; color:#000000">a</span>',
    '<span style="font-variant:small-caps">a</span>',
    '<ol><li value="3" style="text-align:justify">a</li></ol>',
    '<ul type="square"><li>a</li></ul>',
    '<ol><li style="list-style-type:none"><ol style="list-style-type:none"><li>a</li></ol></li></ol>',
    '<p style="padding-left:40px; text-indent:-1cm">a</p>',
    '<p style="margin:0cm 0cm 8pt 36pt">a</p>',
    '<p style="margin-left:.5in; text-indent:-.25in">a</p>',
    '<p style="margin-left:85pt; text-indent:-85pt">a</p>',
    '<p style="text-indent:-2em; line-height:1.5; font-size:120%">a</p>',
    '<p style="font:italic 700 12px/1.5 Times">a</p>',
    '<div style="width:100%; border:1px solid #123456">a</div>',
    '<p><img src="https://example.com/a.png" style="width:200px" /></p>',
    '<span style="background-color:yellow; font-size:1.2em">a</span>',
    '<table><colgroup><col style="width:20%" /></colgroup><tbody><tr><td>a</td></tr></tbody></table>',
    '<center><font size="2">a</font></center>',
    '<table bgcolor="#eeeeee" dir="ltr"><tbody><tr><td nowrap="nowrap" style="padding-right:6%; border-top:1px solid black">a</td></tr></tbody></table>',
  ])('keeps the formatting of older adverts: %s', kept)

  it('keeps the rest of a style when one part is malformed', () => {
    expect(
      sanitizeAdvertForDisplay('<p style="text-align:center; font-size">a</p>'),
    ).toBe('<p style="text-align:center">a</p>')
  })

  it('keeps the other sides when the top or bottom margin is negative', () => {
    const show = (style: string) =>
      sanitizeAdvertForDisplay(`<p style="${style}">a</p>`)

    expect(show('margin:0cm 0cm 8pt -14.2pt')).toBe(
      '<p style="margin:0cm 0cm 8pt -14.2pt">a</p>',
    )
    expect(show('margin:1em 2em -3em')).toBe(
      '<p style="margin:1em 2em  0">a</p>',
    )
  })

  it('reads the height of text as its least height', () => {
    expect(
      sanitizeAdvertForDisplay(
        '<div style="height:40px">a</div><hr style="height:1px" />',
      ),
    ).toBe('<div style="min-height:40px">a</div><hr style="height:1px" />')
  })

  it('reads style names in capitals', () => {
    expect(
      sanitizeAdvertForDisplay(
        '<blockquote style="MARGIN-RIGHT: 0px; TEXT-ALIGN: center">a</blockquote>',
      ),
    ).toBe(
      '<blockquote style="margin-right: 0px; text-align: center">a</blockquote>',
    )
  })
})

describe('sanitizeRegulationDiffForDisplay', () => {
  it.each([
    '<p data-diff="modify">a <del class="diffmod">b</del><ins class="diffmod">c</ins></p>',
    '<p data-diff="insert"><ins class="diffins">a</ins></p>',
    '<p data-diff="delete"><del class="diffdel">a</del></p>',
    '<p><ins class="mod"><strong>a</strong></ins></p>',
    '<p><ins class="diffins diffmove">a</ins><del class="diffdel diffmove">b</del></p>',
    '<hr data-diff="insert" /><hr data-diff="delete" />',
  ])('keeps the marks of a change: %s', (html) => {
    expect(sanitizeRegulationDiffForDisplay(html)).toBe(html)
  })

  it('keeps the headings and layout of a regulation', () => {
    const html =
      '<section><h3 class="article__title">1. gr. <em class="article__name">Heiti</em></h3>' +
      '<p class="indented" style="text-indent:2em">a</p>' +
      '<table class="layout" style="display:table; width:auto"><tbody><tr><td>b</td></tr></tbody></table></section>'

    expect(sanitizeRegulationDiffForDisplay(html)).toBe(html)
  })
})

describe('cleanLegacyHtml', () => {
  it('drops <title> text when extracting the body', () => {
    const result = cleanLegacyHtml(wordDocument)
    expect(result).not.toContain('Auglýsing nr. 123/2025')
    expect(result).toContain('<p>Fyrsta málsgrein.</p>')
  })
})
