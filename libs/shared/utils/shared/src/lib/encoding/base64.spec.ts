import { bytesToBase64, textToBase64 } from './base64'

describe('bytesToBase64', () => {
  it('encodes bytes that are not valid text', () => {
    expect(bytesToBase64(new Uint8Array([0x00, 0xff, 0x80, 0xfe]))).toBe(
      'AP+A/g==',
    )
  })

  it('encodes no bytes as an empty string', () => {
    expect(bytesToBase64(new Uint8Array())).toBe('')
  })
})

describe('textToBase64', () => {
  it('encodes Icelandic letters as UTF-8', () => {
    expect(textToBase64('<p>þðö</p>')).toBe('PHA+w77DsMO2PC9wPg==')
  })

  it('encodes characters outside Latin-1', () => {
    expect(textToBase64('–😀')).toBe('4oCT8J+YgA==')
  })

  it('keeps a multi-megabyte text intact', () => {
    // Three bytes per repeat, so characters fall across the chunk boundaries
    const text = 'aþ'.repeat(1_000_000)

    const decoded = Buffer.from(textToBase64(text), 'base64').toString('utf-8')

    // Compared as a boolean: a failing `toBe` would print both texts
    expect(decoded === text).toBe(true)
  })
})
