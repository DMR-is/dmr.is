import { Box } from '@dmr.is/ui/components/island-is/Box'
import { Stack } from '@dmr.is/ui/components/island-is/Stack'
import { Text } from '@dmr.is/ui/components/island-is/Text'

import {
  type NeutralComparisonDto,
  NeutralGapDirectionEnum,
  SalaryDataBasisEnum,
  type WageGapDecompositionDto,
} from '../../../../gen/fetch'
import { reportText } from '../../../../lib/text'
import { formatPercent, formatSalary } from '../../../../lib/utils'
import { StatisticCard } from '../../../StatisticCard'
import { SalaryDataBasis } from './SalaryDataBasis'

const t = reportText.salaryTab

interface SalaryStatisticsProps {
  maleAverageSalary: string
  femaleAverageSalary: string
  /**
   * The frozen decomposition off `report_result`. Absent for a report whose
   * result has not been computed — the leiðréttur group then does not render at
   * all, which is honest: there is no figure, not a figure of zero.
   */
  decomposition?: WageGapDecompositionDto | null
  /**
   * Karlar og kynsegin, off `report_result` (calculation v5). THE single gate
   * for every kynsegin element here — the kynsegin card and the informational
   * comparison render only when it is non-null. Null on a v1–v4 report, whose
   * kynsegin are counted with women, and on a report without kynsegin.
   */
  neutralComparison?: NeutralComparisonDto | null
  salaryDataBasis?: SalaryDataBasisEnum | null
  salaryDataPeriod?: string | null
}

/**
 * Maps the API's direction code to Icelandic. Codes only cross the wire.
 *
 * Shared by both gap cards on purpose: óleiðréttur and leiðréttur are different
 * figures but the same convention — magnitude plus an explicit direction, never
 * a signed percentage.
 */
const disfavourLabel = (
  direction:
    | WageGapDecompositionDto['oskyrtDirection']
    | WageGapDecompositionDto['rawGapDirection'],
): string => {
  if (direction === 'FEMALE') return t.disfavourFemale
  if (direction === 'MALE') return t.disfavourMale
  return t.disfavourNone
}

/**
 * Direction for the men vs kynsegin comparison. Its own mapping rather than an
 * extension of the one above: the enum is a different one (`NEUTRAL`, not
 * `FEMALE`), and folding the two would let a kynsegin figure read "í óhag
 * kvenna".
 */
const neutralDisfavourLabel = (
  direction: NeutralComparisonDto['rawGapDirection'],
): string => {
  if (direction === NeutralGapDirectionEnum.NEUTRAL)
    return t.neutralComparison.disfavourNeutral
  if (direction === NeutralGapDirectionEnum.MALE)
    return t.neutralComparison.disfavourMale
  return t.neutralComparison.disfavourNone
}

/**
 * The full kynsegin headcount behind the comparison: those with a usable wage
 * plus those excluded for a non-positive one. Shown in the comparison block;
 * the mean card shows `counts.neutral`, the rows its mean is over.
 */
const neutralHeadcount = (comparison: NeutralComparisonDto): number =>
  comparison.counts.neutral + comparison.counts.excluded

export const SalaryStatistics = ({
  maleAverageSalary,
  femaleAverageSalary,
  decomposition,
  neutralComparison,
  salaryDataBasis,
  salaryDataPeriod,
}: SalaryStatisticsProps) => {
  return (
    <Stack space={6}>
      {/* ── Group 1: the two averages and the raw gap they imply ──────────── */}
      <Box>
        <Stack space={2}>
          <Text variant="h4">{t.unadjustedGroupHeading}</Text>
          <Text variant="default">{t.wageGapDescription}</Text>
          {/* Frames the figures below: which period they describe. */}
          <SalaryDataBasis basis={salaryDataBasis} period={salaryDataPeriod} />
          <Box
            display="flex"
            columnGap={[0, 0, 0, 4]}
            rowGap={[2, 2, 2, 0]}
            marginTop={1}
            flexDirection={['column', 'column', 'column', 'row']}
          >
            <StatisticCard
              title={t.avgSalaryMale}
              content={maleAverageSalary}
            />
            <StatisticCard
              title={t.avgSalaryFemale}
              content={femaleAverageSalary}
            />
            {/*
              Calculation v5 only, behind the single gate ("Með kynsegin";
              the PDF never shows it). Read off the frozen comparison rather
              than the live totals, with the number of rows the mean is over in
              the label: a mean resting on one person reads very differently
              from one resting on thirty.

              ⚠️ The raw gap card that follows is still men vs women only —
              kynsegin are not in it, which the warning under the leiðréttur
              block says in words.
            */}
            {neutralComparison && (
              <StatisticCard
                title={`${t.avgSalaryNeutral} (${neutralComparison.counts.neutral})`}
                content={
                  neutralComparison.meanHourlyWageNeutral == null
                    ? '—'
                    : formatSalary(neutralComparison.meanHourlyWageNeutral)
                }
              />
            )}
            {/*
              Sits with the two averages on purpose: it is
              `(hærri − lægri) / hærri` on ARITHMETIC means, so a reader can
              subtract the cards either side of it and arrive at this number.
              That self-verification is why the arithmetic basis was chosen over
              the geometric one, which is stored but not shown.

              ⚠️ Reads `rawGapPercent` off the decomposition, NOT
              `totals.wageGapPercent`. The latter is `(male − female) / male` —
              signed, and with the denominator fixed to men, so the same
              inequality yields a different magnitude depending on which gender
              is ahead (4,00% one way, 4,17% the other on a 100/96 split). That
              form was considered and explicitly rejected; the API exposes
              `rawGapPercent`/`rawGapDirection` for this card precisely so the
              magnitude is symmetric and the direction is stated rather than
              encoded in a minus sign — matching the leiðréttur card below.

              It also went through `.toString()` before, so it rendered a JS
              decimal POINT (`4.2%`) on an Icelandic page while the PDF rendered
              `+4,2%` through `formatPercent`. Same number, two renderings.
            */}
            <StatisticCard
              title={t.wageGapLabel}
              content={
                decomposition?.rawGapPercent == null
                  ? '—'
                  : `${formatPercent(decomposition.rawGapPercent)} ${disfavourLabel(decomposition.rawGapDirection)}`
              }
            />
          </Box>
        </Stack>
      </Box>

      {/* ── Group 2: the compliance figure, deliberately apart ────────────── */}
      {decomposition && (
        <Box>
          <Stack space={2}>
            <Text variant="h4">{t.adjustedGroupHeading}</Text>
            <Text variant="default">{t.adjustedDescription}</Text>
            <AdjustedGapContent
              decomposition={decomposition}
              // Non-null only in the "Með kynsegin" view (see SalaryReportTab).
              showNeutral={neutralComparison != null}
            />
          </Stack>
        </Box>
      )}

      {/* ── Group 3: men vs kynsegin, for information only ────────────────── */}
      {neutralComparison && (
        <NeutralComparisonContent comparison={neutralComparison} />
      )}
    </Stack>
  )
}

/**
 * **Launamunur karla og kynsegin** — calculation v5, FOR INFORMATION ONLY.
 *
 * Same method as the binding figures above, over a men + kynsegin fit, and it
 * decides nothing: no benchmark, no verdict, no úrbótaáætlun.
 *
 * ⚠️ So it never borrows the binding block's dress. No purple card, no Viðmið
 * card and no *Yfir/Undir viðmiði* — any of those would read as a second
 * compliance test, which this is not. The description
 * says "til upplýsinga" before any figure for the same reason.
 *
 * Splits on `available`, like the leiðréttur block: unavailable is a state with
 * reasons, not a figure of zero.
 */
const NeutralComparisonContent = ({
  comparison: c,
}: {
  comparison: NeutralComparisonDto
}) => {
  const tn = t.neutralComparison
  const figure = (
    percent: number | null | undefined,
    direction: NeutralComparisonDto['rawGapDirection'],
  ) =>
    percent == null
      ? '—'
      : `${formatPercent(percent)} ${neutralDisfavourLabel(direction)}`

  // The note that kynsegin are outside the binding gap belongs to the binding
  // block, where it is already shown; repeating it under the block that IS
  // about kynsegin would say the opposite of what this block shows.
  const warnings = c.warnings.filter(
    (code) => code !== 'NEUTRAL_EXCLUDED_FROM_GAP',
  )

  return (
    <Box>
      <Stack space={2}>
        <Text variant="h4">{tn.heading}</Text>
        <Text variant="default">{tn.description}</Text>
        <Text variant="small">
          {`${tn.headcountLabel}: ${neutralHeadcount(c)}`}
        </Text>
        {c.available ? (
          <Box
            display="flex"
            columnGap={[0, 0, 0, 4]}
            rowGap={[2, 2, 2, 0]}
            marginTop={1}
            flexDirection={['column', 'column', 'column', 'row']}
          >
            <StatisticCard
              title={tn.rawLabel}
              content={figure(c.rawGapPercent, c.rawGapDirection)}
            />
            <StatisticCard
              title={tn.adjustedLabel}
              content={figure(c.oskyrtPercent, c.oskyrtDirection)}
            />
          </Box>
        ) : (
          <Box marginTop={1}>
            <Stack space={1}>
              <Text variant="h5">{t.cannotCompute}</Text>
              {c.blockers.map((code) => (
                <Text key={code} variant="small">
                  {tn.blockers[code] ?? code}
                </Text>
              ))}
            </Stack>
          </Box>
        )}
        {c.available && warnings.length > 0 && (
          <Stack space={1}>
            {warnings.map((code) => (
              <Text key={code} variant="small">
                {t.warnings[code as keyof typeof t.warnings] ?? code}
              </Text>
            ))}
          </Stack>
        )}
      </Stack>
    </Box>
  )
}

/**
 * The leiðréttur block. Splits on `oskyrtAvailable` rather than on the figure
 * being null, because the two mean different things: unavailable is a state the
 * engine reports with reasons, and those reasons are the actionable part of the
 * message ("you have 4 women, we need at least 1").
 */
const AdjustedGapContent = ({
  decomposition: d,
  showNeutral,
}: {
  decomposition: WageGapDecompositionDto
  /**
   * The "Með kynsegin" view. In "Karlar og konur" the line naming the
   * kynsegin left out and the `NEUTRAL_EXCLUDED_FROM_GAP` warning are hidden:
   * that view reads as if kynsegin did not exist, as the PDF does, and the
   * switch's hint already says they are left out.
   */
  showNeutral: boolean
}) => {
  const warnings = d.warnings.filter(
    (code) => showNeutral || code !== 'NEUTRAL_EXCLUDED_FROM_GAP',
  )

  if (!d.oskyrtAvailable) {
    return (
      <Box marginTop={1}>
        <Stack space={1}>
          <Text variant="h5">{t.cannotCompute}</Text>
          {d.oskyrtBlockers.map((code) => (
            <Text key={code} variant="small">
              {t.blockers[code as keyof typeof t.blockers] ?? code}
            </Text>
          ))}
          {/*
            Counts stay real even when the figures cannot be — this is the
            actionable half of the message: "you have 0 women, we need at least
            one". Own text keys rather than string-surgery on the card labels.
          */}
          {/*
            Calculation v5: kynsegin are outside this men vs women figure, so
            the ones left out are named — otherwise the counts silently stop
            adding up to the workforce. `counts.neutral` is absent on a v1–v4
            snapshot, where kynsegin were counted in `female`.
          */}
          <Text variant="small">
            {`${t.cohortCountsLabel}: ${d.counts.male} ${t.cohortMale}, ${d.counts.female} ${t.cohortFemale}.`}
            {showNeutral &&
              (d.counts.neutral ?? 0) > 0 &&
              ` ${t.cohortNeutralExcludedPrefix} (${d.counts.neutral}) ${t.cohortNeutralExcludedSuffix}`}
          </Text>
        </Stack>
      </Box>
    )
  }

  // ⚠️ Read off the snapshot's own compliance flag — not from comparing
  // percentages, and no longer from the size of the set either.
  //
  // `oskyrtPercent > benchmarkPercent` is the obvious test and is subtly wrong:
  // it compares figures rounded to 4dp, while compliance is decided on the
  // unrounded log gap. At the boundary those disagree — óskýrt of
  // 0,03978087001184605 against a threshold of 0,0397808700118446 is over, while
  // the displayed percent rounds to exactly 3,9 and the comparison says
  // "within". This card would then read *Undir viðmiði* on a report that is not.
  //
  // `minimumSetSize > 0` was the previous fix and was right while the walk always
  // committed at least one candidate. It no longer does: with a two-directional
  // pool the walk declines a candidate whose correction would push the gap
  // further out, so an EMPTY set on a company that is over the benchmark is
  // reachable — and this card would read *Undir viðmiði* above a live gap.
  //
  // `oskyrtWithinBenchmark` is computed once, in the engine, on the unrounded
  // value. One number, one meaning. The API's auto-review rule reads the same
  // field for the same reason.
  //
  // ⚠️ `!== true`, deliberately, NOT `=== false`. The flag is nullable on the
  // wire — it is absent from `WageGapDecompositionDto`'s required list, so it
  // arrives `undefined` from a snapshot frozen before this deploy, and during any
  // window where this app ships ahead of the API. `undefined === false` is
  // `false`, which would render *Undir viðmiði* over a live gap: the exact
  // failure the paragraph above describes, reintroduced through the SHAPE of the
  // comparison rather than the choice of field. So fail closed — only an explicit
  // `true` may claim compliance, which is the form the API's own rule uses.
  //
  // This cannot mislabel a report whose gap is not computable: the
  // `!d.oskyrtAvailable` branch above has already returned by here.
  const exceeded = d.oskyrtWithinBenchmark !== true

  return (
    <Stack space={2}>
      <Box
        display="flex"
        columnGap={[0, 0, 0, 4]}
        rowGap={[2, 2, 2, 0]}
        marginTop={1}
        flexDirection={['column', 'column', 'column', 'row']}
      >
        {/*
          THE compliance figure. Purple to separate it from the informational
          cards above — those describe the company, this one decides something.
        */}
        <StatisticCard
          title={t.adjustedLabel}
          content={
            d.oskyrtPercent == null
              ? '—'
              : `${formatPercent(d.oskyrtPercent)} ${disfavourLabel(d.oskyrtDirection)}`
          }
          color="purple"
        />
        <StatisticCard
          title={t.benchmarkLabel}
          content={`${formatPercent(d.benchmarkPercent)} · ${
            exceeded ? t.benchmarkExceeded : t.benchmarkWithin
          }`}
        />
        {/*
          The lágmarksmengi count is NOT a card here. It counts rows in the
          úrbótaáætlun table further down the page, so it belongs on that
          heading; sitting beside the two figures above invited reading it as a
          third measurement of the same thing.
        */}
      </Box>

      {/* Soft caveats: the figures ARE computed, but must be shown qualified. */}
      {warnings.length > 0 && (
        <Stack space={1}>
          {warnings.map((code) => (
            <Text key={code} variant="small">
              {t.warnings[code as keyof typeof t.warnings] ?? code}
            </Text>
          ))}
        </Stack>
      )}
    </Stack>
  )
}
