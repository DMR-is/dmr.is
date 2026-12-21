import { maskEmail } from './maskEmail'

describe('maskEmail', () => {
  let originalNodeEnv: string | undefined

  beforeEach(() => {
    originalNodeEnv = process.env['NODE_ENV']
  })

  afterEach(() => {
    process.env['NODE_ENV'] = originalNodeEnv
  })

  it('masks an address in production', () => {
    process.env['NODE_ENV'] = 'production'

    expect(maskEmail('Sending to jon@example.is')).toBe('Sending to --MASKED--')
  })

  it('marks an address in development', () => {
    process.env['NODE_ENV'] = 'development'

    expect(maskEmail('to a.b+c@mail.example.com')).toBe(
      'to **REMOVE_PII: a.b+c@mail.example.com**',
    )
  })

  it('leaves version strings, package names and bare hosts alone', () => {
    process.env['NODE_ENV'] = 'production'
    const text = 'next@15.5.4 @dmr.is/logging-next user@localhost'

    expect(maskEmail(text)).toBe(text)
  })

  it('stays fast on a large value with no address in it', () => {
    process.env['NODE_ENV'] = 'production'
    const value = 'a'.repeat(8_000_000)
    const started = Date.now()

    expect(maskEmail(value)).toBe(value)
    expect(Date.now() - started).toBeLessThan(1000)
  })
})
