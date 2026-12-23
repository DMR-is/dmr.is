import { advertPdfTemplate } from './pdf-advert-template'

describe('advertPdfTemplate', () => {
  it('shows the title and the type as text', () => {
    const html = advertPdfTemplate({
      title: 'Gjöld < 5 kr. & reglur',
      type: 'Lög & reglur',
    })

    expect(html).toContain('<title>Gjöld &lt; 5 kr. &amp; reglur</title>')
    expect(html).toContain(
      '<h1 class="regulation__title">Gjöld &lt; 5 kr. &amp; reglur</h1>',
    )
    expect(html).toContain(
      '<div class="regulation__prefix">LÖG &amp; REGLUR</div>',
    )
  })

  it('writes every HTML part in the form a PDF uses', () => {
    const image = (name: string) => `<img src="http://a.is/${name}.png" />`

    const html = advertPdfTemplate({
      content: image('content'),
      additions: image('additions'),
      signature: image('signature'),
      subSignature: image('subSignature'),
      correction: image('correction'),
    })

    for (const name of [
      'content',
      'additions',
      'signature',
      'subSignature',
      'correction',
    ]) {
      expect(html).toContain(`<img src="https://a.is/${name}.png" />`)
    }
  })

  it('puts the correction after the additions when there are any', () => {
    const html = advertPdfTemplate({
      additions: '<section class="appendix">Viðauki</section>',
      correction: '<div class="correction">Leiðrétt</div>',
    })

    expect(html.indexOf('Leiðrétt')).toBeGreaterThan(html.indexOf('Viðauki'))
    expect(html.match(/Leiðrétt/g)).toHaveLength(1)
  })
})
