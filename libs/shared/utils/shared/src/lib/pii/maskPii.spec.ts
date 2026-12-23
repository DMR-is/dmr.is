import { createPiiReplacer } from './maskPii'

// Synthetic: matches the pattern and isPerson (day 01, month 01), and its
// 010130 prefix is on the lint rule's list of fake national IDs.
const ID = '0101302399'

const stringify = (value: unknown) => JSON.stringify(value, createPiiReplacer())

describe('createPiiReplacer', () => {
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
