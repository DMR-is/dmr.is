import { escapeHtml } from './escapeHtml'

describe('escapeHtml', () => {
  it('escapes every special character', () => {
    expect(escapeHtml(`a & b & c < d > e "f" 'g'`)).toBe(
      'a &amp; b &amp; c &lt; d &gt; e &quot;f&quot; &#39;g&#39;',
    )
  })

  it('leaves other text alone', () => {
    expect(escapeHtml('Dómsmálaráðuneytið, 1. gr.')).toBe(
      'Dómsmálaráðuneytið, 1. gr.',
    )
  })
})
