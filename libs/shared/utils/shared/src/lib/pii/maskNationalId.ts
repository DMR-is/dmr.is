// Imports nothing on purpose: logging-next runs in the Edge runtime.

// borrowed from here https://github.com/HermannBjorgvin/Kennitala/blob/1.2.6/kennitala.js#L150
function isPerson(kt: string) {
  const d = Number.parseInt(kt.substring(0, 2), 10)
  const m = Number.parseInt(kt.substring(2, 4), 10)

  return d > 0 && d <= 31 && m > 0 && m <= 12
}

const nationalIdRegexp = /\b\d{6}-?\d{4}\b/g

// A callback replace masks each match where it was found. Replacing by the
// matched string would hit its first occurrence instead, even inside a longer
// token, and leave the real one in place.
export const maskNationalId = (text: string): string => {
  const isProd = process.env['NODE_ENV'] === 'production'

  return text.replace(nationalIdRegexp, (match) => {
    if (isPerson(match)) {
      return isProd ? '--MASKED--' : `**REMOVE_PII: ${match}**`
    }
    return match
  })
}

// Fields that hold a national ID by name. Elsewhere a number stays a number,
// since Unix times in seconds share the ID's shape and masking them would
// break the JSON; under these names an integer is masked like a string.
const nationalIdFields = new Set([
  'nationalId',
  'kennitala',
  'ssn',
  'national_id',
])

// Use a fresh replacer for each line. Keep object identity when masking keys
// so JSON.stringify and Winston can still detect cycles.
export const createNationalIdReplacer = () => {
  const copies = new WeakMap<object, Record<string, unknown>>()

  return (key: string, value: unknown): unknown => {
    if (typeof value === 'string') return maskNationalId(value)
    if (Number.isInteger(value) && nationalIdFields.has(key)) {
      const digits = String(value)
      const masked = maskNationalId(digits)
      return masked === digits ? value : masked
    }
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
      return value
    }

    const cached = copies.get(value)
    if (cached) return cached

    const keys = Object.keys(value)
    if (keys.every((key) => maskNationalId(key) === key)) return value

    const source = value as Record<string, unknown>
    const copy = Object.fromEntries(
      keys.map((key) => [maskNationalId(key), source[key]]),
    )
    copies.set(value, copy)
    return copy
  }
}
