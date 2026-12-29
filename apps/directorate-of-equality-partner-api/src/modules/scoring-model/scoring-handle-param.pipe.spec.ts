import { BadRequestException } from '@nestjs/common'

import { ScoringHandleParamPipe } from './scoring-handle-param.pipe'

describe('ScoringHandleParamPipe', () => {
  const pipe = new ScoringHandleParamPipe()

  it.each([
    ['our id', '6ad46057-912c-471d-b66a-bc70da17080d'],
    ['an externalId', 'sérfræðingur-1'],
  ])('accepts %s', (_case, value) => {
    expect(pipe.transform(value)).toBe(value)
  })

  it('trims, as the write does', () => {
    expect(pipe.transform(' 42 ')).toBe('42')
  })

  it.each([
    ['empty', ''],
    ['whitespace only', '  '],
    ['absent', undefined],
    ['too long', 'x'.repeat(257)],
    ['one with a control character', 'a\u0000b'],
  ])('refuses %s', (_case, value) => {
    expect(() => pipe.transform(value)).toThrow(BadRequestException)
  })
})
