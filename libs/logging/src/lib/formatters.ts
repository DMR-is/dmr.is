import { MESSAGE } from 'triple-beam'
import { format } from 'winston'

import { maskEmail } from './maskEmail'
import { maskNationalId, maskPiiInObject } from './maskNationalId'

const messageSymbol = MESSAGE as unknown as string

export const maskNationalIdFormatter = format((info) => {
  // Mask email addresses and national IDs in the rendered line. It runs after
  // the json / nestLike format, so the line already holds every metadata
  // value, request bodies included. Addresses go first, so one whose local
  // part is a national ID is still masked whole.
  info[messageSymbol] = maskNationalId(maskEmail(info[messageSymbol]))

  // Mask PII in metadata objects (nationalId, kennitala, ssn, national_id fields)
  const maskedInfo = maskPiiInObject(info)

  return maskedInfo
})
