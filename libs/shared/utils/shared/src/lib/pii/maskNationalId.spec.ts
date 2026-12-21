import { createNationalIdReplacer, maskNationalId } from './maskNationalId'

// Synthetic: matches the pattern and isPerson (day 01, month 01), and its
// 010130 prefix is on the lint rule's list of fake national IDs.
const ID = '0101302399'

const stringify = (value: unknown) =>
  JSON.stringify(value, createNationalIdReplacer())

describe('maskNationalId', () => {
  let originalNodeEnv: string | undefined
  beforeEach(() => {
    originalNodeEnv = process.env['NODE_ENV']
  })
  afterEach(() => {
    process.env['NODE_ENV'] = originalNodeEnv
  })
  it('masks the standalone occurrence, not the same digits inside a longer token', () => {
    process.env['NODE_ENV'] = 'production'
    expect(maskNationalId('ref1801000000 1801000000')).toBe(
      'ref1801000000 --MASKED--',
    )
  })
  describe('in production', () => {
    beforeEach(() => {
      process.env['NODE_ENV'] = 'production'
    })
    it('should mask valid Icelandic national IDs', () => {
      const text = 'User with ID 010190-1234 logged in'
      const masked = maskNationalId(text)
      expect(masked).toBe('User with ID --MASKED-- logged in')
    })
    it('should mask multiple national IDs', () => {
      const text = 'IDs: 010190-1234 and 151201-5678'
      const masked = maskNationalId(text)
      expect(masked).toBe('IDs: --MASKED-- and --MASKED--')
    })
    it('should mask national IDs without hyphens', () => {
      const text = 'ID: 0101901234'
      const masked = maskNationalId(text)
      expect(masked).toBe('ID: --MASKED--')
    })
    it('should not mask invalid dates', () => {
      const text = 'Invalid: 320199-1234' // day 32
      const masked = maskNationalId(text)
      expect(masked).toBe('Invalid: 320199-1234')
    })
    it('should not mask invalid months', () => {
      const text = 'Invalid: 011399-1234' // month 13
      const masked = maskNationalId(text)
      expect(masked).toBe('Invalid: 011399-1234')
    })
  })
  describe('in development', () => {
    beforeEach(() => {
      process.env['NODE_ENV'] = 'development'
    })
    it('should add PII warning instead of masking', () => {
      const text = 'User with ID 010190-1234 logged in'
      const masked = maskNationalId(text)
      expect(masked).toBe('User with ID **REMOVE_PII: 010190-1234** logged in')
    })
    it('should warn for multiple national IDs', () => {
      const text = 'IDs: 010190-1234 and 151201-5678'
      const masked = maskNationalId(text)
      expect(masked).toContain('**REMOVE_PII: 010190-1234**')
      expect(masked).toContain('**REMOVE_PII: 151201-5678**')
    })
  })
  describe('edge cases', () => {
    beforeEach(() => {
      process.env['NODE_ENV'] = 'production'
    })
    it('should handle empty strings', () => {
      const masked = maskNationalId('')
      expect(masked).toBe('')
    })
    it('should handle strings without national IDs', () => {
      const text = 'No national IDs here'
      const masked = maskNationalId(text)
      expect(masked).toBe('No national IDs here')
    })
    it('should handle national IDs at string boundaries', () => {
      const text = '010190-1234'
      const masked = maskNationalId(text)
      expect(masked).toBe('--MASKED--')
    })
    it('should mask valid dates only (day 01-31)', () => {
      expect(maskNationalId('010199-1234')).toBe('--MASKED--')
      expect(maskNationalId('311299-1234')).toBe('--MASKED--')
      expect(maskNationalId('000199-1234')).toBe('000199-1234') // day 00
      expect(maskNationalId('320199-1234')).toBe('320199-1234') // day 32
    })
    it('should mask valid months only (month 01-12)', () => {
      expect(maskNationalId('010199-1234')).toBe('--MASKED--')
      expect(maskNationalId('011299-1234')).toBe('--MASKED--')
      expect(maskNationalId('010099-1234')).toBe('010099-1234') // month 00
      expect(maskNationalId('011399-1234')).toBe('011399-1234') // month 13
    })
  })
})

describe('createNationalIdReplacer', () => {
  const ENV = process.env

  beforeEach(() => {
    process.env = { ...ENV, NODE_ENV: 'production' }
  })

  afterEach(() => {
    process.env = ENV
  })

  it('masks strings at any depth and leaves numbers alone', () => {
    const parsed = JSON.parse(
      stringify({ a: { b: [`kt ${ID}`] }, exp: 1801000000 }),
    )
    expect(parsed).toEqual({ a: { b: ['kt --MASKED--'] }, exp: 1801000000 })
  })

  it('masks an ID-shaped integer under a national ID field name', () => {
    const parsed = JSON.parse(
      stringify({
        rows: [
          { nationalId: 1012901234, ssn: 1012901234 },
          { national_id: 1012901234, kennitala: 1012901234 },
        ],
        exp: 1012901234,
      }),
    )
    expect(parsed).toEqual({
      rows: [
        { nationalId: '--MASKED--', ssn: '--MASKED--' },
        { national_id: '--MASKED--', kennitala: '--MASKED--' },
      ],
      exp: 1012901234,
    })
  })

  it('keeps a field-named number that is not ID-shaped a number', () => {
    expect(stringify({ nationalId: 42, kennitala: 3201901234 })).toBe(
      '{"nationalId":42,"kennitala":3201901234}',
    )
  })

  it('masks ID-shaped keys of plain objects and class instances', () => {
    class Lookups {
      [ID] = 'found'
    }
    expect(stringify({ plain: { [ID]: 1 }, instance: new Lookups() })).toBe(
      '{"plain":{"--MASKED--":1},"instance":{"--MASKED--":"found"}}',
    )
  })

  it('reuses one key copy so a cycle stays detectable', () => {
    const cyclic: Record<string, unknown> = {}
    cyclic[ID] = cyclic
    expect(() => stringify({ cyclic })).toThrow(/circular/i)
  })

  it('masks each value once in development', () => {
    process.env['NODE_ENV'] = 'development'
    expect(stringify({ nationalId: ID })).toBe(
      `{"nationalId":"**REMOVE_PII: ${ID}**"}`,
    )
  })
})
