'use client'

import { useState } from 'react'

import { Box } from '@dmr.is/ui/components/island-is/Box'
import { Inline } from '@dmr.is/ui/components/island-is/Inline'
import { RadioButton } from '@dmr.is/ui/components/island-is/RadioButton'
import { Text } from '@dmr.is/ui/components/island-is/Text'

import { Stack } from '@island.is/island-ui/core'

import {
  type BenefitsBreakdownDto,
  GenderEnum,
  type NeutralComparisonDto,
  type PayDispersionDto,
  ReportOutlierGroupDto,
  SalaryByGenderAndScoreDto,
  type SalaryChartPointDto,
  SalaryDataBasisEnum,
  type WageGapDecompositionDto,
} from '../../../../gen/fetch'
import { reportText } from '../../../../lib/text'
import {
  foldDeviationDirection,
  formatSalary,
  isLegacyCalculationVersion,
} from '../../../../lib/utils'
import { Empty } from '../../../Empty'
import { OutlierPlanTable } from './OutlierPlanTable'
import { PayComponentsTable } from './PayComponentsTable'
import { PayDispersionTable } from './PayDispersionTable'
import { SalaryDistributionChart } from './SalaryDistributionChart'
import { SalaryStatistics } from './SalaryStatistics'

const v = reportText.salaryTab.viewSwitch

interface SalaryReportTabProps {
  data: SalaryByGenderAndScoreDto
  /**
   * The frozen decomposition off `report_result`. Optional because a report
   * whose result has not been computed has none — the leiðréttur block then
   * does not render, rather than rendering a zero.
   */
  decomposition?: WageGapDecompositionDto | null
  /**
   * Karlar og kynsegin (calculation v5), for information only. ⚠️ THE single
   * gate for every kynsegin element on the tab — the chart series, the
   * meðaltímakaup card, the comparison block and the pay-components row all
   * render only when it is non-null. Null on a v1–v4 report (kynsegin counted
   * with women, rendered exactly as before) and on a report without kynsegin.
   */
  neutralComparison?: NeutralComparisonDto | null
  /** Raw-gender chart source on a v5 report; null on v1–v4. */
  chartPoints?: SalaryChartPointDto[] | null
  /** `result.calculationVersion` — only to word the cohort line for v1–v4. */
  calculationVersion?: string | null
  /** Viðbótarlaun / aukagreiðslur per gender — monthly krónur, not rates. */
  payComponents?: BenefitsBreakdownDto | null
  /**
   * Ábendingar — informational, derived on read rather than frozen. A SECOND
   * instrument: see `PayDispersionTable`, which renders nothing at all unless the
   * company is within the benchmark.
   */
  payDispersion?: PayDispersionDto | null
  /**
   * Ábendingar as if kynsegin did not exist — what the "Karlar og konur" view
   * shows, and what the salary PDF prints. Null without kynsegin.
   */
  payDispersionWithoutNeutral?: PayDispersionDto | null
  reportId: string
  groups: ReportOutlierGroupDto[]
  outlierDate?: Date
  outliersPostponed?: boolean
  salaryDataBasis?: SalaryDataBasisEnum | null
  salaryDataPeriod?: string | null
}

export const SalaryReportTab = ({
  data,
  decomposition,
  neutralComparison,
  chartPoints,
  calculationVersion,
  payComponents,
  payDispersion,
  payDispersionWithoutNeutral,
  reportId,
  groups,
  outliersPostponed,
  outlierDate,
  salaryDataBasis,
  salaryDataPeriod,
}: SalaryReportTabProps) => {
  const [view, setView] = useState<'menAndWomen' | 'withNeutral'>('menAndWomen')

  if (!data) {
    return (
      <Empty
        title={reportText.salaryTab.emptyTitle}
        message={reportText.salaryTab.emptyMessage}
      />
    )
  }

  /*
   * Two views, only when the report has kynsegin (`neutralComparison` is the
   * gate). "Karlar og konur", the default, is every figure as if kynsegin did
   * not exist — what the regulation asks for and what the salary PDF prints.
   * "Með kynsegin" adds them to every descriptive figure. The binding men vs
   * women gap, its verdict and the úrbótaáætlun never include kynsegin, so they
   * read the same in both.
   */
  const hasNeutral = neutralComparison != null
  const showNeutral = hasNeutral && view === 'withNeutral'
  const shownChartPoints =
    hasNeutral && !showNeutral
      ? (chartPoints ?? null)?.filter(
          (point) => point.gender !== GenderEnum.NEUTRAL,
        )
      : chartPoints
  const shownPayDispersion =
    hasNeutral && !showNeutral
      ? (payDispersionWithoutNeutral ?? payDispersion)
      : payDispersion
  const shownPayComponents =
    payComponents && hasNeutral && !showNeutral
      ? {
          ...payComponents,
          overall: payComponents.overallWithoutNeutral ?? payComponents.overall,
        }
      : payComponents

  const members = (decomposition?.employees ?? []).filter(
    (employee) => employee.inMinimumSet,
  )

  return (
    <Stack space={6}>
      {hasNeutral && (
        <Stack space={1}>
          <Text id="salary-view-label" variant="h5" as="h3">
            {v.legend}
          </Text>
          <div role="radiogroup" aria-labelledby="salary-view-label">
            <Inline space={3}>
              <RadioButton
                id="salary-view-men-and-women"
                name="salary-view"
                value="menAndWomen"
                label={v.menAndWomen}
                checked={view === 'menAndWomen'}
                onChange={() => setView('menAndWomen')}
              />
              <RadioButton
                id="salary-view-with-neutral"
                name="salary-view"
                value="withNeutral"
                label={v.withNeutral}
                checked={view === 'withNeutral'}
                onChange={() => setView('withNeutral')}
              />
            </Inline>
          </div>
          <Text variant="small">
            {showNeutral ? v.withNeutralHint : v.menAndWomenHint}
          </Text>
        </Stack>
      )}
      <SalaryDistributionChart
        data={data}
        decomposition={decomposition}
        // Supplies the chart's marks on a report WITHIN the benchmark; above it
        // they come from `inMinimumSet`. Only one can apply — see `isMarked`.
        payDispersion={shownPayDispersion}
        chartPoints={shownChartPoints}
        showNeutral={showNeutral}
        legacyBundling={isLegacyCalculationVersion(calculationVersion)}
      />
      {/* Below the chart, as its own section — monthly krónur, so it is kept
          clear of the tímakaup figures rather than mixed among them. */}
      <PayComponentsTable data={shownPayComponents} showNeutral={showNeutral} />
      <SalaryStatistics
        maleAverageSalary={formatSalary(data.totals.maleAverageSalary)}
        femaleAverageSalary={formatSalary(data.totals.femaleAverageSalary)}
        decomposition={decomposition}
        neutralComparison={showNeutral ? neutralComparison : null}
        salaryDataBasis={salaryDataBasis}
        salaryDataPeriod={salaryDataPeriod}
      />
      {groups.length > 0 && (
        <Box marginBottom={4}>
          <OutlierPlanTable
            reportId={reportId}
            groups={groups}
            minimumSetSize={decomposition?.minimumSetSize}
            // ⚠️ Folded over the SNAPSHOT, not over the table's rows. The
            // groups below are paged at 10, so folding the fetched rows would
            // report "below" for a group whose overpaid member happens to sit
            // on page 2. The snapshot carries every member of the set.
            //
            // No `members.length > 0` guard: the fold itself returns `undefined`
            // when there is nothing to fold, and the prompt then does not render.
            // Guarding here as well would just be a second place to get it wrong.
            direction={foldDeviationDirection(
              members.map((employee) => employee.payStatus),
            )}
            outliersPostponed={outliersPostponed}
            outlierDate={outlierDate}
          />
        </Box>
      )}
      {/*
        ⚠️ LAST, and outside the `groups.length > 0` gate. Last because the
        obligation must be read before the advisory: putting a list that asks
        nothing above the one that asks for a reason and an action per person is
        the exact confusion this section exists to avoid.

        Outside the `groups.length > 0` gate because the two LISTS are mutually
        exclusive by construction — ábendingar rows are produced only for a company
        within the benchmark, which is precisely when the lágmarksmengi, and
        therefore `groups`, is empty.

        ⚠️ The two SECTIONS are not mutually exclusive: a blocked report renders its
        reason whatever the population, so an over-benchmark company under the
        12-employee floor shows an úrbótaáætlun and a "cannot be assessed" note
        together. That is intended — one asks for explanations, the other explains
        why it has nothing to show.
      */}
      <PayDispersionTable payDispersion={shownPayDispersion} />
    </Stack>
  )
}
