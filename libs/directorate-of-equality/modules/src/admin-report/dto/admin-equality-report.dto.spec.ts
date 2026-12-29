import { plainToInstance } from 'class-transformer'
import { validateSync } from 'class-validator'

import { textToBase64 } from '@dmr.is/utils-shared/encoding/base64'

import {
  MAX_EQUALITY_HTML_BYTES,
  resolveEqualityContent,
} from '../../report/lib/equality-content'
import { AdminEqualityReportDto } from './admin-equality-report.dto'

/** The content that is stored for `html` sent as `textToBase64(html)`. */
const storedContent = (html: string) => {
  const dto = plainToInstance(AdminEqualityReportDto, {
    equalityReportContent: textToBase64(html),
  })

  expect(
    validateSync(dto, { skipMissingProperties: true, whitelist: true }),
  ).toEqual([])

  return resolveEqualityContent(dto).equalityReportContent
}

describe('AdminEqualityReportDto equalityReportContent', () => {
  it('stores the HTML that textToBase64 encoded', () => {
    const html =
      '<p>Jafnréttisáætlun – það er öllum í hag 😀</p>' +
      '<ul><li>Æðstu stjórnendur</li></ul>' +
      '<p style="text-align: center;">Miðjað</p>'

    expect(storedContent(html)).toBe(html)
  })

  it('stores a plan just under the size limit', () => {
    // `<p></p>` is 7 bytes and `á` is 2, so this is one byte under the limit
    const html = `<p>${'á'.repeat((MAX_EQUALITY_HTML_BYTES - 8) / 2)}</p>`

    // Compared as a boolean: a failing `toBe` would print both texts
    expect(storedContent(html) === html).toBe(true)
  })
})
