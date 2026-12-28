import { ensureFileScopeToken } from './misc'

describe('ensureFileScopeToken', () => {
  it.each([
    '0123-2021',
    '3f2b8c1e-5d4a-4e6f-9a7b-1c2d3e4f5a6b',
    'foo.bar',
    'foo..bar',
    '--',
    'a'.repeat(128),
  ])('accepts %j', (token) => {
    expect(ensureFileScopeToken(token)).toBe(token)
  })

  it.each([
    undefined,
    '',
    'a',
    '.foo',
    'foo.',
    '..',
    'foo/bar',
    '../foo',
    'foo bar',
    'foo\n',
    `${'a'.repeat(127)}/`,
    'a'.repeat(129),
    ['foo'],
  ])('rejects %j', (token) => {
    expect(ensureFileScopeToken(token)).toBeUndefined()
  })
})
