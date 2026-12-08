import { Text } from '@dmr.is/ui/components/island-is/Text'

import { type SalaryTotalsDto } from '../../../../gen/fetch'
import { reportText } from '../../../../lib/text'

const t = reportText.salaryTab.cohort

interface CohortSummaryProps {
  totals: SalaryTotalsDto
  /**
   * Whether the report was computed before kynsegin became their own cohort
   * (calculation v1–v4). Only then is the "kynsegin are counted with women" hint
   * true; the API folds them into `femaleCount` for those reports itself.
   */
  legacyBundling?: boolean
  /**
   * The "Með kynsegin" view. In "Karlar og konur" (the default) kynsegin are
   * left out of the count and the total, as in every other figure of that
   * view. `neutralCount` is 0 on v1–v4 and without kynsegin, so this only
   * matters on a v5 report that has them.
   */
  showNeutral?: boolean
}

/**
 * How many employees the figures below rest on, with the gender split.
 *
 * Sits above the chart because it frames everything under it: a gap computed
 * over 6 people and one computed over 600 warrant different confidence, and
 * nothing else on the page states the cohort size. It is the first thing a
 * reviewer needs and was previously only inferable by counting scatter points.
 *
 * ⚠️ **This is the analysed cohort, not a company headcount** — hence
 * "Starfsmenn í greiningu" rather than "Starfsmannafjöldi". The two are usually
 * the same number, but nothing in the schema guarantees it: the only
 * company-level figure DMR holds is `employeeCountCategory`, a bucket (0–24 /
 * 25–49 / 50+), so a real headcount cannot be printed here even where it would
 * be wanted. Labelling this as the company's staff count would be a claim the
 * data does not support.
 *
 * Read off `totals` rather than `report.result`, so it renders for any report
 * whose chart renders — the frozen snapshot carries a three-way count, but only
 * per score bucket, and only once a result exists.
 */
export const CohortSummary = ({
  totals,
  legacyBundling = false,
  showNeutral = false,
}: CohortSummaryProps) => {
  // Three terms since calculation v5: `femaleCount` is women only and kynsegin
  // are `neutralCount`. On a v1–v4 report the API still folds kynsegin into
  // `femaleCount` and reports `neutralCount` as 0, so the sum is the whole
  // cohort either way.
  const neutralCount = showNeutral ? totals.neutralCount : 0
  const total = totals.maleCount + totals.femaleCount + neutralCount

  if (total === 0) return null

  const hasNeutral = neutralCount > 0
  const hint = hasNeutral ? t.hintNeutral : legacyBundling ? t.hintLegacy : null

  // One line, not a labelled stack: this is context for the chart it sits
  // under, so it must not compete with the analysis figures for attention.
  return (
    <Text variant="small" color="dark300">
      {`${t.label}: ${total}${t.separator}${totals.maleCount} ${t.male}${t.separator}${totals.femaleCount} ${t.female}`}
      {hasNeutral && `${t.separator}${neutralCount} ${t.neutral}`}
      {hint && ` — ${hint}`}
    </Text>
  )
}
