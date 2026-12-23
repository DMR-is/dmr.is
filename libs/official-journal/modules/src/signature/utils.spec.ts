// Loaded before `./utils`: the models import each other, and this order works.
// eslint-disable-next-line simple-import-sort/imports
import '../journal'

import { SignatureRecordModel } from './models/signature-record.model'
import { signatureTemplate } from './utils'

const member = (id: string, texts = {}) => ({ id, name: 'Jón & Co.', ...texts })

const record = (overrides = {}) =>
  ({
    institution: 'Mennta- & barnamálaráðuneytið',
    signatureDate: '2026-03-02T00:00:00.000Z',
    additional: null,
    chairman: null,
    members: [member('1')],
    ...overrides,
  }) as unknown as SignatureRecordModel

describe('signatureTemplate', () => {
  it('shows the institution and the names as text', () => {
    const html = signatureTemplate(record())

    expect(html).toContain('Mennta- &amp; barnamálaráðuneytið')
    expect(html).toContain('<strong>Jón &amp; Co.</strong>')
    expect(html).toContain('2. mars 2026.')
  })

  it('shows the texts around a name and the additional signature as text', () => {
    const html = signatureTemplate(
      record({
        chairman: member('2', {
          textAbove: 'F.h. A & B',
          textAfter: '<staðgengill>',
          textBelow: 'C & D',
        }),
        additional: 'E & F',
      }),
    )

    expect(html).toContain('F.h. A &amp; B')
    expect(html).toContain('</strong> &lt;staðgengill&gt;')
    expect(html).toContain('C &amp; D')
    expect(html).toContain('<em>E &amp; F</em>')
  })
})
