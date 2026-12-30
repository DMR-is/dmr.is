import { ReportCriterionTypeEnum } from '../../report-criterion/models/report-criterion.model'
import type {
  ParsedCriterionDto,
  ParsedReportDto,
  ParsedSubCriterionStepDto,
} from '../../report-excel/dto/parsed-report.dto'
import {
  computeStepScore,
  MANDATORY_JOB_BASED_CRITERIA,
  MAX_CRITERIA,
} from '../../report-excel/workbook.schema'

/**
 * Test-only. Pads a payload up to semantic validity, moving **every score by the
 * same amount.**
 *
 * A fixture states its own weights, because a step's score is derived from them.
 * The padding adds the mandatory criterion types the fixture lacks and gives the
 * first of them whatever weight is left of the 100%. Every role is assigned to
 * step 1 of 2 on it, so everybody gains `5 × the weight left`, and no gap, fit or
 * outlier set depends on the fixture being padded.
 *
 * It will not complete assignments on criteria the fixture brought itself.
 * Choosing a step there means choosing a score, which is the fixture's business
 * and not this helper's.
 */
export const padToSemanticValidity = (
  parsed: ParsedReportDto,
): ParsedReportDto => {
  const present = new Set(parsed.criteria.map((c) => c.type))
  const missing = MANDATORY_JOB_BASED_CRITERIA.filter((t) => !present.has(t))

  const weightLeft =
    100 -
    parsed.criteria
      .flatMap((criterion) => criterion.subCriteria)
      .reduce((total, sub) => total + sub.weight, 0)
  if (weightLeft < 0 || (weightLeft > 0 && missing.length === 0)) {
    throw new Error(
      `padToSemanticValidity cannot bring the fixture to 100%: ${weightLeft}% is left for ${missing.length} padded criteria`,
    )
  }

  const filler: ParsedCriterionDto[] = missing.map((type, index) => ({
    type,
    title: `${type} (padding)`,
    description: 'Padding — see padToSemanticValidity',
    weight: index === 0 ? weightLeft : 0,
    subCriteria: [
      {
        title: `${type} sub`,
        description: 'Padding',
        weight: index === 0 ? weightLeft : 0,
        steps: makeSteps(2, index === 0 ? weightLeft : 0),
      },
    ],
  }))

  const criteria = [...parsed.criteria, ...filler]

  // A padded fixture sits at exactly MAX_CRITERIA today (one job-based, one
  // personal, three filler). Add a fifth mandatory type, or a criterion to a
  // fixture, and the fixture itself breaches the ceiling — failing with a
  // capacity error that says nothing about what changed. Say it here instead.
  if (criteria.length > MAX_CRITERIA) {
    throw new Error(
      `padToSemanticValidity produced ${criteria.length} criteria, over the MAX_CRITERIA ceiling of ${MAX_CRITERIA}. The fixture brought ${parsed.criteria.length} and ${filler.length} mandatory types had to be padded in — give the fixture fewer criteria, or raise the ceiling.`,
    )
  }

  // A criterion weighs what its sub-criteria do.
  const weighted = criteria.map((criterion) => ({
    ...criterion,
    weight: criterion.subCriteria.reduce((total, sub) => total + sub.weight, 0),
  }))

  const fillerAssignments = filler.map((criterion) => ({
    criterionTitle: criterion.title,
    subTitle: criterion.subCriteria[0].title,
    stepOrder: 1,
  }))

  return {
    ...parsed,
    criteria: weighted,
    roles: parsed.roles.map((role) => ({
      ...role,
      stepAssignments: [...role.stepAssignments, ...fillerAssignments],
    })),
  }
}

/** Test-only. A scale of `count` steps, scored the way the server scores it. */
export const makeSteps = (
  count: number,
  weight: number,
): ParsedSubCriterionStepDto[] =>
  Array.from({ length: count }, (_, index) => ({
    order: index + 1,
    description: `step ${index + 1}`,
    score: computeStepScore(index + 1, count, weight),
  }))

/**
 * Test-only. A PERSONAL criterion with `stepCount` steps, for a fixture that
 * needs per-employee score variation. Step n scores `n / stepCount × weight × 10`.
 *
 * Which is the only way to get it: a role owns the job-based criteria and an
 * employee owns only the personal ones, so two people in one role differ
 * exactly and only in their einstaklingsbundið scoring. Fixtures that used to
 * vary score by assigning employees individually onto a job-based
 * sub-criterion are expressing something the domain does not allow.
 */
export const personalCriterion = (
  weight: number,
  stepCount: number,
  title = 'Einstaklingsbundid',
  subTitle = 'Frammistada',
): ParsedCriterionDto => ({
  type: ReportCriterionTypeEnum.PERSONAL,
  title,
  description: 'Personal criterion',
  weight,
  subCriteria: [
    {
      title: subTitle,
      description: 'Personal sub-criterion',
      weight,
      steps: makeSteps(stepCount, weight),
    },
  ],
})
