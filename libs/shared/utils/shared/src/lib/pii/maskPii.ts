import { maskEmail } from './maskEmail'
import { maskNationalId } from './maskNationalId'

// Mask the whole address before matching a national ID in its local part.
export const maskPii = (text: string) => maskNationalId(maskEmail(text))

// Fields that hold a national ID by name. Elsewhere a number stays a number,
// since Unix times in seconds can have the same shape as national IDs.
const nationalIdFields = new Set([
  'nationalId',
  'kennitala',
  'ssn',
  'national_id',
])

// Use a fresh replacer for each line. Keep object identity when masking keys
// so JSON.stringify and Winston can still detect cycles.
export const createPiiReplacer = () => {
  const copies = new WeakMap<object, Record<string, unknown>>()

  return (key: string, value: unknown): unknown => {
    if (typeof value === 'string') return maskPii(value)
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
    if (keys.every((key) => maskPii(key) === key)) return value

    const source = value as Record<string, unknown>
    const copy = Object.fromEntries(
      keys.map((key) => [maskPii(key), source[key]]),
    )
    copies.set(value, copy)
    return copy
  }
}
