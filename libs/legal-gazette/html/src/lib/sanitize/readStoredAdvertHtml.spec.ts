import { readStoredAdvertHtml } from './readStoredAdvertHtml'

describe('readStoredAdvertHtml', () => {
  it('returns HTML stored as base64 as HTML', () => {
    const stored = Buffer.from('<p align="center">Þrotabú</p>').toString(
      'base64',
    )

    expect(readStoredAdvertHtml(stored)).toBe(
      '<p style="text-align:center">Þrotabú</p>',
    )
  })

  it.each([
    '<div class="old"><p align="center">Eldri auglýsing<br></p></div>',
    'Test',
    '',
    null,
    undefined,
  ])('returns anything else exactly as stored: %s', (stored) => {
    expect(readStoredAdvertHtml(stored)).toBe(stored)
  })
})
