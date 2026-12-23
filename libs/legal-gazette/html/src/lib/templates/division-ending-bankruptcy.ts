import { isNotEmpty } from 'class-validator'

import { amountFormat } from '@dmr.is/utils-shared/format/number'

import { DivisionEndingTemplateProps } from './types'
import {
  escapeHtml,
  formatNationalId,
  getElement,
  getTableCell,
  getTableHeaderCell,
  parseAndFormatDate,
} from './utils'

export function getDivisionEndingBankruptcyTemplate({
  courtDistrict = '',
  endingDate = '',
  judgementDate = '',
  settlementName = '',
  settlementNationalId = '',
  settlementDeclaredClaims = '',
  content = '',
}: DivisionEndingTemplateProps): string {
  const [formattedJudgementDate] = parseAndFormatDate(judgementDate)
  const [formattedEndingDate] = parseAndFormatDate(endingDate)

  const intro = getElement({
    text: `Með úrskurði ${courtDistrict}, uppkveðnum ${formattedJudgementDate}, var neðangreint bú tekið til gjaldþrotaskipta. Sama dag var undirritaður lögmaður skipaður skiptastjóri í þrotabúinu. Skiptum var lokið þann ${formattedEndingDate}.`,
  })

  const tableHeaderName = getTableHeaderCell('Nafn bús:')
  const declaredClaimsHeader = getTableHeaderCell(
    settlementDeclaredClaims ? 'Lýstar kröfur:' : '',
  )

  const settlementMarkup = [
    settlementName,
    settlementNationalId ? `kt. ${formatNationalId(settlementNationalId)}` : '',
  ]
    .filter(isNotEmpty)
    .map(escapeHtml)
    .join(', <br />')

  const settlementCell = getTableCell({ html: settlementMarkup })

  const declaredClaimsCell = getTableCell({
    text: settlementDeclaredClaims
      ? amountFormat(settlementDeclaredClaims)
      : '',
  })

  const tableMarkup = `
    <table>
      <tbody>
        <tr>
          ${tableHeaderName}
          ${declaredClaimsHeader}
        </tr>
        <tr>
          ${settlementCell}
          ${declaredClaimsCell}
        </tr>
      </tbody>
    </table>
  `

  const markupArr = [intro, content, tableMarkup].filter(isNotEmpty)

  return markupArr.join('')
}
