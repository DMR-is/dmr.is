import { formatIsk } from './utils'

describe('formatIsk', () => {
  it('groups thousands with a dot', () => {
    expect(formatIsk(4500)).toBe('4.500')
    expect(formatIsk(12000)).toBe('12.000')
  })

  it('leaves amounts under a thousand ungrouped', () => {
    expect(formatIsk(999)).toBe('999')
  })
})
