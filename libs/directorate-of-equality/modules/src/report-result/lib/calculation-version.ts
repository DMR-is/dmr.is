import { GenderEnum } from '../../report/models/report.enums'

/**
 * The calculation version frozen onto every `report_result`. See the version
 * history on `ReportResultService` for what each one changed.
 */
export const REPORT_RESULT_CALCULATION_VERSION = 'v5'

/**
 * Whether a frozen result was computed with kynsegin counted as women (every
 * version before `v5`).
 *
 * ⚠️ **Why the live statistics need this.** The admin statistics endpoints and
 * the PDF compute their averages, buckets and pay components LIVE from
 * `report_employee`, while the gap figures beside them are frozen. Under `v5`
 * rules a pre-`v5` report would print women-only averages next to a gap that
 * counted kynsegin as women. So for those reports the live figures keep the old
 * rule, and an old report reads exactly as it did when it was filed — the
 * no-backfill decision applied to everything a reader sees, not only to the
 * frozen JSON.
 *
 * No result at all (a draft) is computed under the current rules.
 */
export function bundlesNeutralWithFemale(
  calculationVersion: string | null | undefined,
): boolean {
  return (
    typeof calculationVersion === 'string' &&
    /^v[1-4]$/.test(calculationVersion)
  )
}

/** The gender a pre-`v5` report's live statistics group a row under. */
export function legacyGender(gender: GenderEnum): GenderEnum {
  return gender === GenderEnum.NEUTRAL ? GenderEnum.FEMALE : gender
}
