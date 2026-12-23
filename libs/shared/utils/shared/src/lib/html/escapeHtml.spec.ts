import { escapeHtml } from './escapeHtml'

describe('escapeHtml', () => {
  it('writes the characters that HTML uses as entities', () => {
    expect(escapeHtml(`Lög & reglur <1> "a" 'b'`)).toBe(
      'Lög &amp; reglur &lt;1&gt; &quot;a&quot; &#39;b&#39;',
    )
  })

  it('shows an entity as it was typed', () => {
    expect(escapeHtml('&amp;')).toBe('&amp;amp;')
  })

  it('gives an empty string when there is no value', () => {
    expect(escapeHtml(undefined)).toBe('')
    expect(escapeHtml(null)).toBe('')
  })
})
