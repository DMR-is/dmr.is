import { MESSAGE } from 'triple-beam'
import { format } from 'winston'

import {
  createNationalIdReplacer,
  maskNationalId,
} from '@dmr.is/utils-shared/pii/maskNationalId'

const messageSymbol = MESSAGE as unknown as string

const json = format.json()

// Supplying a replacer replaces logform's default one, which writes a BigInt
// as a string (logform/json.js), so keep that before masking.
const createJsonReplacer = () => {
  const maskNationalIds = createNationalIdReplacer()
  return (key: string, value: unknown) =>
    maskNationalIds(key, typeof value === 'bigint' ? value.toString() : value)
}

// Masks while serialising, never the finished line: masking the line would
// also hit numbers shaped like national IDs and break the JSON. logform's json
// format reads the replacer at transform time, so each line gets a fresh one
// and the replacer's per-line state never carries over.
export const maskedJsonFormatter = format((info) =>
  json.transform(info, { replacer: createJsonReplacer() }),
)

// The development line is not JSON, so masking the rendered text is safe.
export const maskRenderedLineFormatter = format((info) => {
  info[messageSymbol] = maskNationalId(info[messageSymbol])
  return info
})
