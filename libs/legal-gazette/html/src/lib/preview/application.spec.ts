import { ApplicationTypeEnum } from '@dmr.is/legal-gazette-schemas'

import { sanitizeLegalGazetteHtml } from '../sanitize/sanitizeLegalGazetteHtml'
import { getApplicationPreview } from './application'

const HTML =
  '<p style="text-align: center;">Þrotabú</p>' +
  '<ol><li><p>Fyrsta</p></li><li value="7"><p>Sjöunda</p></li></ol>' +
  '<table class="layout layout--list"><tbody><tr><td>a)</td></tr></tbody></table>'

const preview = (html: string) =>
  getApplicationPreview(ApplicationTypeEnum.COMMON, {
    fields: { caption: 'Yfirskrift', html },
  }).html

describe('getApplicationPreview', () => {
  it('shows a common advert as it will be stored', () => {
    expect(preview(HTML)).toContain(sanitizeLegalGazetteHtml(HTML))
    expect(preview(HTML)).toContain('<li value="7"><p>Sjöunda</p></li>')
    expect(preview(HTML)).toContain('<table class="layout layout--list">')
  })

  it('shows the same advert when the text is held as base64', () => {
    expect(preview(Buffer.from(HTML).toString('base64'))).toBe(preview(HTML))
  })
})
