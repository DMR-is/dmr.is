import { numberFormat } from '@dmr.is/utils-shared/format/number'

import {
  type CompanyDto,
  CompanySizeEnum,
  ReportTypeEnum,
  type WageGapEmployeeDto,
} from '../gen/fetch'
import { reportText, sharedText } from './text'

/* eslint-disable @typescript-eslint/no-non-null-assertion */
export const getBaseUrlFromServerSide = (includePrefix = false): string => {
  const url = process.env.BASE_URL!
  return includePrefix ? url : url.replace(/^https?:\/\//, '')
}

export const formatNationalId = (nationalId = '') => {
  // Format: XXXXXX-XXXX or XXXXXXXXXX or XXXXXX XXXX
  const cleaned = nationalId.replace(/[^0-9]/g, '')
  if (cleaned.length !== 10) {
    return nationalId // Return as is if not 10 digits
  }
  return `${cleaned.slice(0, 6)}-${cleaned.slice(6)}`
}

export const mapGender = (gender?: string) => {
  switch (gender) {
    case 'FEMALE':
      return 'Kona'
    case 'MALE':
      return 'Karl'
    case 'NEUTRAL':
      return 'Hlutlaus skráning kyns í Þjóðskrá'
    default:
      return 'Óþekkt'
  }
}

export const EMPLOYEE_RANGES = [
  { value: CompanySizeEnum.SMALL, label: '0–24' },
  { value: CompanySizeEnum.MEDIUM, label: '25–49' },
  { value: CompanySizeEnum.LARGE, label: '50+' },
  { value: CompanySizeEnum.UNKNOWN, label: 'Óþekkt' },
]

export const formatSalary = (v: number) =>
  new Intl.NumberFormat('is-IS').format(Math.round(v)).replaceAll(',', '.')

/**
 * A declared average headcount, e.g. `1.234,5`. Up to the column's two
 * decimals, trailing zeros dropped, so a whole number reads as one.
 *
 * Built by hand rather than with `Intl.NumberFormat('is-IS')` for the reason
 * `formatTimestampDate` gives: without Icelandic locale data the runtime falls
 * back to en-US and would print `1,234.5`.
 */
export const formatEmployeeCount = (v: number | null | undefined): string => {
  if (v === null || v === undefined) return '—'
  const [whole, fraction] = (Math.round(Math.abs(v) * 100) / 100)
    .toString()
    .split('.')
  const grouped = numberFormat(Number(whole))
  const sign = v < 0 ? '−' : ''
  return fraction ? `${sign}${grouped},${fraction}` : `${sign}${grouped}`
}

/** A change in headcount with its sign always shown: `+2`, `−0,5`, `0`. */
export const formatEmployeeDelta = (v: number): string => {
  const rounded = Math.round(v * 100) / 100
  if (rounded === 0) return '0'
  return rounded > 0
    ? `+${formatEmployeeCount(rounded)}`
    : formatEmployeeCount(rounded)
}

/**
 * A `DATEONLY` field off the API (`YYYY-MM-DD`) as `dd.mm.yyyy`.
 *
 * ⚠️ Splits the string rather than going through `new Date(...)`. An ISO
 * date-only string parses as UTC midnight, so `toLocaleDateString` renders the
 * PREVIOUS day for any viewer west of UTC — `2027-03-01` shows as 28.02.2027 in
 * New York. Iceland is UTC+0 year-round so the bug is invisible locally, which
 * is exactly why it survives. The value carries no time and no zone; treating
 * it as an instant is the mistake.
 *
 * The API's `formatDate` in `report-pdf/lib/format.ts` handles both shapes: it
 * splits a `YYYY-MM-DD` string the same way, and keeps a local-parts path for
 * the real instants it also receives (`report.correction_deadline`). This
 * helper is date-only by construction — do not widen it to accept a `Date`.
 */
export const formatIsoDate = (v: string | null | undefined) => {
  if (!v) return '—'
  const [year, month, day] = v.split('-')
  if (!year || !month || !day) return '—'
  return `${day}.${month}.${year}`
}

/**
 * A real instant off the API (a `TIMESTAMPTZ`, e.g. `company.nextEqualityReportDueAt`
 * or `report.createdAt`) as `dd.mm.yyyy` in the viewer's own zone.
 *
 * ⚠️ NOT `toLocaleDateString('is-IS')`, which is what this replaces. That call
 * renders `3/29/2026` wherever the runtime lacks Icelandic locale data and
 * falls back to en-US — which is every environment we ship to, browser and
 * Node alike, unless full ICU happens to be present. It fails silently: no
 * error, no warning, just a US date in an Icelandic admin UI. Building the
 * string ourselves removes the dependency entirely.
 *
 * ⚠️ NOT `formatIsoDate` either, even though both render `dd.mm.yyyy`. That one
 * splits on `-` and expects a bare `YYYY-MM-DD`; handed a timestamp it returns
 * `29T23:59:59.000Z.03.2026`, because the day part carries the rest of the
 * string with it. The two helpers exist because the two shapes genuinely differ:
 * a DATEONLY carries no zone and must NOT be parsed as an instant, and an
 * instant must be read in the viewer's zone rather than split as text.
 *
 * Local parts, not UTC: these values are real moments, so the date a viewer
 * should see is the date it was where they are. The register writes its seeded
 * deadlines at 23:59:59+00 precisely so the calendar day survives that reading
 * for anyone at or behind UTC.
 */
export const formatTimestampDate = (
  v: string | Date | null | undefined,
): string => {
  if (!v) return '—'
  const date = v instanceof Date ? v : new Date(v)
  if (Number.isNaN(date.getTime())) return '—'
  const day = String(date.getDate()).padStart(2, '0')
  const month = String(date.getMonth() + 1).padStart(2, '0')
  return `${day}.${month}.${date.getFullYear()}`
}

/**
 * A pay rate with its unit attached. Always prefer this to bare `formatSalary`
 * for tímakaup: `4.884` under a label like "Meðallaun" reads as a monthly salary
 * two orders of magnitude too low, and nothing on the page corrects the
 * impression. Mirrors the API's `formatHourlyRate` in
 * `report-pdf/lib/format.ts` so the web and the PDF cannot drift.
 */
export const formatHourlyRate = (v: number | null | undefined) =>
  v == null ? '—' : `${formatSalary(v)} ${reportText.salaryTab.hourlyUnit}`

/**
 * Which way a set of listed employees deviates from the fitted line.
 *
 * The úrbótaáætlun's explanation fields (`reason` / `action` / signature) live on
 * `report_outlier_group`, not on the per-employee join, and whoever builds the
 * groups composes them freely — so a group can legitimately contain someone paid
 * below their starfsmatsstig and someone paid above. `mixed` is therefore a real
 * third case, not a fallback.
 *
 * `ON_LINE` cannot be a member of the lágmarksmengi (a zero residual carries
 * none of the gap), so it is treated as absent rather than given a fourth
 * branch.
 */
export type DeviationDirection = 'below' | 'above' | 'mixed'

/**
 * ⚠️ Returns `undefined` when there is nothing to fold, and callers must render
 * no prompt at all in that case.
 *
 * `mixed` was the previous answer and is wrong: it asserts that the list spans
 * both sides of the line, which is a claim about data that is absent — the same
 * class of mistake as rendering 0% for a gap that is not computable. Both call
 * sites can reach it (a group whose ordinals no longer resolve against the
 * fetched rows; a report with no frozen decomposition), and only one of them used
 * to guard, so the guard belongs here where it cannot be forgotten.
 *
 * ⚠️ Typed off the DTO rather than as `string`. Through `string` these comparisons
 * still compile after the API renames an enum member, and every group would then
 * fall silently to the mixed prompt.
 */
export const foldDeviationDirection = (
  payStatuses: readonly (WageGapEmployeeDto['payStatus'] | null | undefined)[],
): DeviationDirection | undefined => {
  let below = false
  let above = false
  for (const status of payStatuses) {
    if (status === 'UNDERPAID') below = true
    else if (status === 'OVERPAID') above = true
  }
  if (below && !above) return 'below'
  if (above && !below) return 'above'
  return below && above ? 'mixed' : undefined
}

/**
 * A percentage to one decimal, or an em dash when not computable. `signed` adds
 * an explicit `+` to positives; negatives always carry their own minus.
 *
 * Mirrors the API's `formatPercent` in `report-pdf/lib/format.ts`
 * character-for-character — same decimal count, same comma, same ASCII sign — so
 * the PDF and the web cannot print two different renderings of one number.
 *
 * ⚠️ Not interchangeable with `formatPercentValue` below, which they sit beside:
 * this one renders a *computed* number for display, that one echoes a
 * *config-stored string* and deliberately passes malformed input through
 * untouched. Reaching for the wrong one turns a broken config row into a
 * confident `0,0%`.
 */
export const formatPercent = (
  v: number | null | undefined,
  { signed = false }: { signed?: boolean } = {},
) => {
  if (v == null) return '—'
  const formatted = v.toFixed(1).replace('.', ',')
  const sign = signed && v > 0 ? '+' : ''
  return `${sign}${formatted}%`
}

/**
 * Renders a config-stored percentage ("3.9") the Icelandic way ("3,9"). Config
 * values arrive as free-form strings, so anything non-numeric is passed through
 * untouched — a malformed entry stays visible instead of rendering as "NaN".
 */
export const formatPercentValue = (value: string) => {
  const parsed = Number(value.trim())

  return value.trim() === '' || !Number.isFinite(parsed)
    ? value
    : new Intl.NumberFormat('is-IS', { maximumFractionDigits: 2 }).format(
        parsed,
      )
}

/**
 * Parses a percentage typed by a user, accepting the Icelandic decimal comma.
 * Returns null when the input is not a usable positive number.
 *
 * Deliberately stricter than `Number`: the shape mirrors the API's own
 * `THRESHOLD_VALUE_PATTERN`, so the client rejects the same inputs the server
 * would rather than accepting `"1e0"` or `"0x2"` and failing on submit. The
 * two-decimal cap is what keeps the confirmation step honest — `formatPercentValue`
 * renders at most two decimals, so a value like `3,999` would otherwise be
 * confirmed as "úr 4% í 4%" and saved as something else.
 */
const PERCENT_INPUT_PATTERN = /^\d+([.,]\d{1,2})?$/

export const parsePercentInput = (value: string): number | null => {
  const trimmed = value.trim()

  if (!PERCENT_INPUT_PATTERN.test(trimmed)) return null

  const parsed = Number(trimmed.replace(',', '.'))

  return parsed > 0 ? parsed : null
}

/**
 * Reads the active config-stored percentage, returning null when the row is not
 * a usable number. Mirrors `ConfigService.assertThresholdIsLowered` exactly —
 * `Number`, not the laxer `parseFloat` the analysis readers use — so that a
 * hand-edited row like `"3,9"` reads as broken on both sides rather than being
 * compared against `3` here and rejected by the API on submit.
 *
 * Callers must treat null as "cannot be compared against", not as "no
 * constraint": the API refuses the update outright in that state.
 */
export const parseStoredPercent = (value: string): number | null => {
  const parsed = Number(value.trim())

  return value.trim() !== '' && Number.isFinite(parsed) ? parsed : null
}

/**
 * Matches the API's 409 message "Company already has a <TYPE> report in
 * status <STATUS> (providerId: ...). Resolve it before submitting another."
 * and returns the localized status label, or null for any other message.
 */
export const parseInflightConflictStatus = (message: string): string | null => {
  const match = message.match(/already has a \w+ report in status (\w+)/i)
  if (!match) return null
  const status = match[1].toUpperCase()
  return (
    sharedText.statusLabels[status as keyof typeof sharedText.statusLabels] ??
    status
  )
}

/**
 * What a report is called in the admin UI. A salary report that carries an
 * úrbótaáætlun is named for the plan, so one report reads the same on every
 * screen that lists it.
 */
export const reportTypeLabel = (
  type: ReportTypeEnum,
  includesImprovementPlan: boolean,
): string =>
  type === ReportTypeEnum.SALARY
    ? includesImprovementPlan
      ? sharedText.typeLabels.IMPROVEMENT_PLAN
      : sharedText.typeLabels.SALARY
    : sharedText.typeLabels.EQUALITY

/**
 * Whether a frozen result was computed before kynsegin became their own cohort
 * (calculation v1–v4). Those reports counted kynsegin with women ("M vs F+N")
 * everywhere, and the API keeps serving them that way, so they render exactly
 * as they always did.
 *
 * ⚠️ Not a kynsegin gate. Whether to show a kynsegin element is decided by
 * `result.neutralComparison` alone — this only answers "was the old convention
 * in force", which is a different question (a v5 report with no kynsegin has a
 * null comparison and is not legacy).
 */
export const isLegacyCalculationVersion = (
  version: string | null | undefined,
): boolean => version != null && /^v[1-4]$/.test(version)

export const COMPANY_SIZE_LABEL: Record<CompanySizeEnum, string> = {
  [CompanySizeEnum.UNKNOWN]: 'Óþekkt',
  [CompanySizeEnum.SMALL]: '0–24',
  [CompanySizeEnum.MEDIUM]: '25–49',
  [CompanySizeEnum.LARGE]: '50+',
}

/**
 * The company's ÍSAT2008 classification, as the dotted code plus its Icelandic
 * description ("01.11.0 — Kornrækt…").
 *
 * Falls back to the bare `isatCategoryCode` when the resolved `isatCategory` is
 * absent. The code is a plain column on the company and always present, while
 * the description needs the reference table joined in (see
 * `buildCompanyIsatCategoryInclude` on the API side) — showing the code alone
 * beats showing nothing for a company that does have a classification.
 *
 * `undefined` means genuinely unclassified, which both callers render as their
 * own empty-value fallback.
 */
export const formatIsatCategory = (company: CompanyDto) => {
  const { isatCategory, isatCategoryCode } = company

  if (isatCategory) {
    return `${isatCategory.codeDotted} — ${isatCategory.description}`
  }

  return isatCategoryCode ?? undefined
}
