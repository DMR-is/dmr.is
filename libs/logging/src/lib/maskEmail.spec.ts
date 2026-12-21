import { maskEmail } from './maskEmail'

// NODE_ENV is 'test' here, so the development marker is used.
describe('maskEmail', () => {
  it('masks an address', () => {
    expect(maskEmail('Sending to jon@example.is')).toBe(
      'Sending to **REMOVE_PII: jon@example.is**',
    )
  })

  it('masks every address in a JSON line', () => {
    const line = JSON.stringify({
      body: { contactEmail: 'umsokn@example.is' },
      to: ['a.b+c@mail.example.com', 'd_e@example.is'],
    })

    expect(maskEmail(line)).not.toMatch(/example\.(is|com)"/)
    expect(maskEmail(line).match(/REMOVE_PII/g)).toHaveLength(3)
  })

  it('masks an address on an internationalised domain', () => {
    expect(maskEmail('to jon@dæmi.is')).toBe('to **REMOVE_PII: jon@dæmi.is**')
  })

  it('leaves version strings, package names and bare hosts alone', () => {
    const text =
      'sequelize@6.37.8 @nestjs/core node_modules/@dmr.is/logging user@localhost'

    expect(maskEmail(text)).toBe(text)
  })

  it('stays fast on a large body with no address in it', () => {
    const body = 'a'.repeat(8_000_000)
    const started = Date.now()

    expect(maskEmail(body)).toBe(body)
    expect(Date.now() - started).toBeLessThan(1000)
  })
})
