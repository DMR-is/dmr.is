import { BadRequestException } from '@nestjs/common'

import {
  MAX_PAID_HOURS_PER_MONTH,
  MIN_PAID_HOURS_PER_MONTH,
} from '../../constants'
import { ReportCriterionTypeEnum } from '../../report-criterion/models/report-criterion.model'
import { computeRegularWages } from '../../report-employee/models/report-employee.model'
import {
  ParsedCriterionDto,
  ParsedReportDto,
  ParsedRoleDto,
} from '../../report-excel/dto/parsed-report.dto'
import {
  computeStepScore,
  MAX_CRITERIA,
  MAX_EMPLOYEES,
  MAX_PERSONAL_SUB_CRITERIA,
  MAX_ROLES,
  MAX_STEPS,
  MAX_SUB_CRITERIA_PER_CRITERION,
  MAX_TITLE_LENGTH,
  MAX_TOTAL_SUB_CRITERIA,
  MAX_WEIGHT,
  MIN_STEPS,
  MIN_WEIGHT,
} from '../../report-excel/workbook.schema'
import { collectEmployeeFieldIssues } from './employee-field-rules'
import {
  employeeLabel,
  PayloadIssueBag,
  PayloadIssueScope,
  roleLabel,
  subCriterionLabel,
} from './parsed-payload-issues'
import {
  collectParsedPayloadSemantics,
  subKey,
} from './parsed-payload-semantics'

/**
 * Composite Map keys over a criterion/sub-criterion pair, and over that pair
 * plus a step.
 *
 * Both separate with NUL, via the shared {@link subKey} — the one byte that
 * cannot occur in a title. They used to join with `|`, which was sound while
 * these rules only ever ran on a workbook. They now run on a `ParsedReportDto`
 * arriving as JSON, where `criterionTitle` and `subTitle` are bare
 * `@ApiString()` with no pattern, so `|` is a legal character in either.
 *
 * The collision is trivially reachable and silent: `('A|B', 'C', 1)` and
 * `('A', 'B|C', 1)` produced the same key. The semantics gate, keyed on NUL,
 * correctly saw two distinct sub-criteria and passed a payload assigning both —
 * and then one step score overwrote the other in `stepScoreByKey`. No error was
 * raised, and the resulting score is an employee's x-coordinate in the wage-gap
 * regression.
 */
export const stepKey = (
  criterionTitle: string,
  subTitle: string,
  stepOrder: number,
) => `${subKey(criterionTitle, subTitle)}\0${stepOrder}`

/** The same pair without a step — see `knownSubKeys`. */
const subPairKey = (criterionTitle: string, subTitle: string) =>
  subKey(criterionTitle, subTitle)

/**
 * The gate every scoring **payload** passes, whichever channel it arrived on:
 * an imported workbook, a partner API submission, or the island.is portal's
 * direct submit. Both the analysis preview and the submission call it, so a
 * payload that previews clean cannot be refused at submit for a reason the
 * preview knew.
 *
 * **The island.is draft path is not covered, and cannot be by this function.**
 * The portal runs it once, when a draft is seeded from a workbook
 * (`report-draft-seed.service.ts`); every edit afterwards goes through the
 * draft CRUD and sync endpoints, and `report-draft-submit.service.ts`
 * re-scores through `persistScores` without re-validating. Deleting a
 * sub-criterion or clearing a classification after seed still lowers a score
 * and submits clean. Guarding that path means reading the persisted tree, not
 * a `ParsedReportDto` — it never holds one.
 *
 * **Every fault is reported at once.** The checks used to throw on the first
 * one, which turned a first-time field mapping into one round trip per
 * mistake; they now accumulate and the whole list comes back as
 * `ApiErrorDto.details`. Continuing past a fault is safe because each check is
 * local — none of them establishes an invariant a later one relies on.
 *
 * Two bounds keep that from becoming an attack surface, and both are load
 * bearing: the capacity ceilings still fail on the first breach
 * (`assertWithinCapacity`), and the list itself is capped (`MAX_ISSUES`). The
 * second is what covers a payload that breaches nothing — 10 000 employees and
 * 100 personal sub-criteria are both legal, and one missing assignment per pair
 * is a million messages.
 *
 * Cross-field semantics — the four mandatory criterion types, weights summing
 * to 100%, complete classifications — come from
 * `collectParsedPayloadSemantics`, which used to run inside the workbook
 * parser and so could not see a hand-built payload at all. See that file for
 * why an incomplete classification is the dangerous one.
 *
 * Pre-flight integrity checks on the parsed payload — surfaces malformed
 * input as a 400 before any DB writes. Catches duplicate titles/employee
 * ordinals, unusable paid hours or regluleg laun (either would make reglulegt
 * tímakaup undefined), sub-criteria whose step count falls outside
 * the allowed MIN_STEPS–MAX_STEPS range, unknown role references in
 * employees, and step assignments that don't resolve to a node in the parsed
 * criteria tree. Also enforces the report capacity ceilings (criteria, roles,
 * employees, per-criterion / total / personal sub-criteria) — see the MAX_*
 * constants in workbook.schema — so oversized payloads are rejected with a
 * clear message on both the import and application submit paths.
 *
 * Returns a `(criterionTitle|subTitle|stepOrder) → step score` map so the
 * caller can compute employee total scores in memory without re-walking
 * the criteria tree.
 */
/**
 * Report-level capacity ceilings, and the one part of payload validation that
 * still **fails on the first fault**.
 *
 * Deliberately not accumulated with everything else. These are generous sanity
 * limits rather than domain rules, so a payload that breaches one will never be
 * accepted whatever else is true of it — and walking it anyway is the whole
 * exposure. The completeness rules are O(employees × sub-criteria).
 *
 * `ParsedReportDto` states the same limits.
 *
 * **Exported** so the scoring model's validator runs these rules rather than
 * restating them. It restated them once and drifted: `MAX_CRITERIA` is 5, four
 * mandatory job-based types plus one personal already sit at the cap, and a
 * model that split one criterion in two reported VALID and then threw here on
 * both preview and submit.
 */
export function assertWithinCapacity(parsed: ParsedReportDto): void {
  const issues = new PayloadIssueBag()
  collectCapacityIssues(parsed, issues)
  collectTitleLengthIssues(parsed, issues)
  if (issues.hasIssues) {
    throw new BadRequestException(issues.messages.slice(0, 1))
  }
}

/** An array, or a count standing in for one the caller did not load. */
interface Sized {
  readonly length: number
}

/** The limits behind {@link assertWithinCapacity}, for a caller with a list. */
export function collectCapacityIssues(
  parsed: Record<'criteria' | 'roles' | 'employees', Sized>,
  issues: PayloadIssueBag,
): void {
  if (parsed.criteria.length > MAX_CRITERIA) {
    issues.add(
      PayloadIssueScope.CRITERIA,
      `Að hámarki ${MAX_CRITERIA} viðmið eru leyfð; fjöldi var ${parsed.criteria.length}`,
    )
  }
  if (parsed.roles.length > MAX_ROLES) {
    issues.add(
      PayloadIssueScope.ROLES,
      `Að hámarki ${MAX_ROLES} störf eru leyfð; fjöldi var ${parsed.roles.length}`,
    )
  }
  if (parsed.employees.length > MAX_EMPLOYEES) {
    issues.add(
      PayloadIssueScope.EMPLOYEES,
      `Að hámarki ${MAX_EMPLOYEES} starfsmenn eru leyfðir; fjöldi var ${parsed.employees.length}`,
    )
  }
}

type CriterionSize = Pick<ParsedCriterionDto, 'title' | 'type'> & {
  subCriteria: Sized
}

/** The title limit, for criteria, sub-criteria and jobs. */
export function collectTitleLengthIssues(
  { criteria, roles }: ParsedReportDto,
  issues: PayloadIssueBag,
): void {
  const isTooLong = ({ title }: { title: string }) =>
    title.length > MAX_TITLE_LENGTH

  if (criteria.some(isTooLong)) {
    issues.add(
      PayloadIssueScope.CRITERIA,
      `Heiti viðmiðs má að hámarki vera ${MAX_TITLE_LENGTH} stafir`,
    )
  }
  if (criteria.some(({ subCriteria }) => subCriteria.some(isTooLong))) {
    issues.add(
      PayloadIssueScope.SUB_CRITERIA,
      `Heiti undirviðmiðs má að hámarki vera ${MAX_TITLE_LENGTH} stafir`,
    )
  }
  if (roles.some(isTooLong)) {
    issues.add(
      PayloadIssueScope.ROLES,
      `Heiti starfs má að hámarki vera ${MAX_TITLE_LENGTH} stafir`,
    )
  }
}

const isWeight = (weight: number): boolean =>
  weight >= MIN_WEIGHT && weight <= MAX_WEIGHT

/** The limits on sub-criteria: per criterion, in total, and personal ones. */
export function collectSubCriteriaCapacityIssues(
  criteria: ReadonlyArray<CriterionSize>,
  issues: PayloadIssueBag,
): void {
  for (const criterion of criteria) {
    collectCriterionCapacityIssues(criterion, issues)
  }
  collectSubCriteriaTotalIssues(countSubCriteria(criteria), issues)
}

/** The limit on the sub-criteria of one criterion. */
export function collectCriterionCapacityIssues(
  { title, subCriteria }: CriterionSize,
  issues: PayloadIssueBag,
): void {
  if (subCriteria.length > MAX_SUB_CRITERIA_PER_CRITERION) {
    issues.add(
      PayloadIssueScope.SUB_CRITERIA,
      `Viðmið „${title}“ er með ${subCriteria.length} undirviðmið; að hámarki ${MAX_SUB_CRITERIA_PER_CRITERION} eru leyfð á hvert viðmið`,
    )
  }
}

/** All the sub-criteria, and the personal ones among them. */
export function countSubCriteria(criteria: ReadonlyArray<CriterionSize>): {
  total: number
  personal: number
} {
  let total = 0
  let personal = 0
  for (const { type, subCriteria } of criteria) {
    total += subCriteria.length
    if (type === ReportCriterionTypeEnum.PERSONAL) {
      personal += subCriteria.length
    }
  }
  return { total, personal }
}

/** The limits on the counts from {@link countSubCriteria}. */
export function collectSubCriteriaTotalIssues(
  { total, personal }: { total: number; personal: number },
  issues: PayloadIssueBag,
): void {
  if (total > MAX_TOTAL_SUB_CRITERIA) {
    issues.add(
      PayloadIssueScope.SUB_CRITERIA,
      `Að hámarki ${MAX_TOTAL_SUB_CRITERIA} undirviðmið eru leyfð samtals; fjöldi var ${total}`,
    )
  }
  if (personal > MAX_PERSONAL_SUB_CRITERIA) {
    issues.add(
      PayloadIssueScope.SUB_CRITERIA,
      `Að hámarki ${MAX_PERSONAL_SUB_CRITERIA} persónubundin undirviðmið eru leyfð; fjöldi var ${personal}`,
    )
  }
}

/**
 * Exported for the same reason as {@link assertWithinCapacity}: duplicate role
 * titles and duplicate criterion titles are rejected here, and a validator that
 * did not know it was weaker than the gate it claimed parity with.
 */
export function collectParsedPayloadIntegrity(
  parsed: ParsedReportDto,
  issues: PayloadIssueBag,
): Map<string, number> {
  const roleTitles = new Set<string>()
  for (const role of parsed.roles) {
    if (roleTitles.has(role.title)) {
      issues.add(
        PayloadIssueScope.ROLES,
        `Tvítekið heiti starfs í innsendum gögnum: „${role.title}“`,
      )
    }
    roleTitles.add(role.title)
  }

  const stepScoreByKey = new Map<string, number>()
  // Which (criterion, sub-criterion) pairs exist at all, as opposed to which
  // (criterion, sub, step) triples do. That split divides one fault from
  // another rather than deduplicating a message:
  //
  //   - pair missing entirely      → reported HERE, and this function must own
  //     it, because it is the only gate some callers run
  //   - pair real, step order bad  → reported here too, below
  //   - pair real, wrong OWNER     → `collectParsedPayloadSemantics`, which is
  //     the only one that knows a role owns the job-based criteria and an
  //     employee only the personal ones
  //
  // Reporting the missing pair from the semantic collection instead would read
  // as tidier and would make `assertParsedPayloadIntegrity` blind to a
  // dangling assignment: `computeEmployeeScores` does `?? 0`, so the score
  // silently comes out low.
  const knownSubKeys = new Set<string>()
  const criterionTitles = new Set<string>()
  for (const criterion of parsed.criteria) {
    if (criterionTitles.has(criterion.title)) {
      issues.add(
        PayloadIssueScope.CRITERIA,
        `Tvítekið heiti viðmiðs í innsendum gögnum: „${criterion.title}“`,
      )
    }
    criterionTitles.add(criterion.title)

    if (!isWeight(criterion.weight)) {
      issues.add(
        PayloadIssueScope.CRITERIA,
        `Vægi viðmiðsins „${criterion.title}“ er ${criterion.weight}%; leyfilegt bil er ${MIN_WEIGHT}–${MAX_WEIGHT}%`,
      )
    }

    const subTitlesInCriterion = new Set<string>()
    for (const sub of criterion.subCriteria) {
      if (subTitlesInCriterion.has(sub.title)) {
        issues.add(
          PayloadIssueScope.SUB_CRITERIA,
          `Tvítekið heiti undirviðmiðs undir „${criterion.title}“: „${sub.title}“`,
        )
      }
      subTitlesInCriterion.add(sub.title)

      if (sub.steps.length < MIN_STEPS || sub.steps.length > MAX_STEPS) {
        issues.add(
          PayloadIssueScope.SUB_CRITERIA,
          `Undirviðmið „${subCriterionLabel(
            criterion.title,
            sub.title,
          )}“ er með ${
            sub.steps.length
          } þrep; leyfilegt bil er ${MIN_STEPS}–${MAX_STEPS}`,
        )
      }

      if (!isWeight(sub.weight)) {
        issues.add(
          PayloadIssueScope.SUB_CRITERIA,
          `Vægi undirviðmiðsins „${subCriterionLabel(
            criterion.title,
            sub.title,
          )}“ er ${sub.weight}%; leyfilegt bil er ${MIN_WEIGHT}–${MAX_WEIGHT}%`,
        )
      }

      // The score is the step's share of the scale, so orders run from 1 to its length.
      const badOrder = sub.steps.find(
        ({ order }) =>
          !Number.isInteger(order) || order < 1 || order > sub.steps.length,
      )
      if (badOrder) {
        issues.add(
          PayloadIssueScope.SUB_CRITERIA,
          `Þrepanúmer undir „${subCriterionLabel(
            criterion.title,
            sub.title,
          )}“ verða að vera samfelld frá 1 til ${sub.steps.length}; fann ${badOrder.order}`,
        )
      }

      knownSubKeys.add(subPairKey(criterion.title, sub.title))

      const stepOrders = new Set<number>()
      for (const step of sub.steps) {
        if (stepOrders.has(step.order)) {
          issues.add(
            PayloadIssueScope.SUB_CRITERIA,
            `Tvítekið þrepanúmer undir „${subCriterionLabel(
              criterion.title,
              sub.title,
            )}“: ${step.order}`,
          )
        }
        stepOrders.add(step.order)
        stepScoreByKey.set(
          stepKey(criterion.title, sub.title, step.order),
          // Derived here for every channel; `step.score` is output only.
          computeStepScore(step.order, sub.steps.length, sub.weight),
        )
      }
    }
  }

  collectSubCriteriaCapacityIssues(parsed.criteria, issues)

  // Assignments that name a step the criteria tree does not contain. The
  // completeness question — every required assignment PRESENT — is the
  // semantic collection below; this is the other direction.
  for (const role of parsed.roles) {
    if (issues.isFull) {
      break
    }

    for (const assignment of role.stepAssignments) {
      if (
        !knownSubKeys.has(
          subPairKey(assignment.criterionTitle, assignment.subTitle),
        )
      ) {
        issues.add(
          PayloadIssueScope.ROLE_CLASSIFICATION,
          `${roleLabel(
            role.title,
          )}: vísar í óþekkt undirviðmið „${subCriterionLabel(
            assignment.criterionTitle,
            assignment.subTitle,
          )}“`,
        )

        continue
      }

      const key = stepKey(
        assignment.criterionTitle,
        assignment.subTitle,
        assignment.stepOrder,
      )
      if (!stepScoreByKey.has(key)) {
        issues.add(
          PayloadIssueScope.ROLE_CLASSIFICATION,
          `${roleLabel(role.title)}: vísar í óþekkt þrep ${
            assignment.stepOrder
          } undir „${subCriterionLabel(
            assignment.criterionTitle,
            assignment.subTitle,
          )}“`,
        )
      }
    }
  }

  const employeeOrdinals = new Set<number>()
  for (const employee of parsed.employees) {
    // The list of issues is complete.
    if (issues.isFull) {
      break
    }

    if (employeeOrdinals.has(employee.ordinal)) {
      issues.add(
        PayloadIssueScope.EMPLOYEES,
        `Tvítekið raðnúmer starfsmanns í innsendum gögnum: ${employee.ordinal}`,
        { ordinal: employee.ordinal },
      )
    }
    employeeOrdinals.add(employee.ordinal)

    collectEmployeeFieldIssues(employee, issues)

    // Two guards where there was one, because reglulegt tímakaup has two ways
    // to be undefined: no denominator, or nothing in the numerator. Both would
    // otherwise reach the regression as NaN / Infinity and silently poison every
    // downstream statistic rather than failing here.
    if (
      !Number.isFinite(employee.paidHours) ||
      employee.paidHours < MIN_PAID_HOURS_PER_MONTH ||
      employee.paidHours > MAX_PAID_HOURS_PER_MONTH
    ) {
      issues.add(
        PayloadIssueScope.EMPLOYEES,
        `${employeeLabel(employee.ordinal)}: ógildar greiddar stundir ${
          employee.paidHours
        }; gildið verður að vera á bilinu ${MIN_PAID_HOURS_PER_MONTH}–${MAX_PAID_HOURS_PER_MONTH}`,
        { ordinal: employee.ordinal },
      )
    }

    // Aukagreiðslur are deliberately NOT part of this sum any more, so an
    // employee paid entirely in incidental pay now fails here where they
    // previously passed. That is a real category of person, not only a
    // data-entry error, and admitting them is planned — but it cannot be done
    // by relaxing this guard alone: their tímakaup is 0, and the decomposition
    // takes `Math.log(hourlyWage)`, so letting them through returns -Infinity
    // and NaNs every downstream figure. Admitting them needs an explicit,
    // visible exclusion set. See `.plans/doe/plan-launalidir-2-0.md` §Deferred.
    if (computeRegularWages(employee) <= 0) {
      issues.add(
        PayloadIssueScope.EMPLOYEES,
        `${employeeLabel(
          employee.ordinal,
        )}: engin regluleg laun; grunnlaun og viðbótarlaun mega ekki vera 0 samanlagt`,
        { ordinal: employee.ordinal },
      )
    }

    if (!roleTitles.has(employee.roleTitle)) {
      issues.add(
        PayloadIssueScope.EMPLOYEES,
        `${employeeLabel(employee.ordinal)}: vísar í óþekkt starf „${
          employee.roleTitle
        }“`,
        { ordinal: employee.ordinal },
      )
    }

    for (const assignment of employee.personalStepAssignments) {
      if (
        !knownSubKeys.has(
          subPairKey(assignment.criterionTitle, assignment.subTitle),
        )
      ) {
        issues.add(
          PayloadIssueScope.EMPLOYEE_CLASSIFICATION,
          `${employeeLabel(
            employee.ordinal,
          )}: vísar í óþekkt undirviðmið „${subCriterionLabel(
            assignment.criterionTitle,
            assignment.subTitle,
          )}“`,
          { ordinal: employee.ordinal },
        )

        continue
      }

      const key = stepKey(
        assignment.criterionTitle,
        assignment.subTitle,
        assignment.stepOrder,
      )
      if (!stepScoreByKey.has(key)) {
        issues.add(
          PayloadIssueScope.EMPLOYEE_CLASSIFICATION,
          `${employeeLabel(employee.ordinal)}: vísar í óþekkt þrep ${
            assignment.stepOrder
          } undir „${subCriterionLabel(
            assignment.criterionTitle,
            assignment.subTitle,
          )}“`,
          { ordinal: employee.ordinal },
        )
      }
    }
  }

  return stepScoreByKey
}

/**
 * Structural integrity only, as its own answer.
 *
 * **No production caller, deliberately.** Every path that takes a payload now
 * runs `assertParsedPayloadValid` instead, because this one cannot tell a
 * complete report from an unscoreable fragment: it says nothing about the
 * mandatory criterion types, the weight totals, or whether every role and
 * employee is actually classified. A caller that reaches for it because the
 * name sounds sufficient gets a payload that scores — just not the scores
 * anyone intended.
 *
 * Kept because the split is the point: what this function checks is what a
 * single payload can be judged on in isolation, and everything
 * `collectParsedPayloadSemantics` adds needs the whole tree assembled. The
 * spec next door asserts the difference, which is the clearest statement of
 * what the semantic rules are for.
 */
export function assertParsedPayloadIntegrity(
  parsed: ParsedReportDto,
): Map<string, number> {
  assertWithinCapacity(parsed)

  const issues = new PayloadIssueBag()
  const stepScoreByKey = collectParsedPayloadIntegrity(parsed, issues)

  if (issues.hasIssues) {
    throw new BadRequestException(issues.messages)
  }

  return stepScoreByKey
}

/**
 * Total score per employee = sum of step scores assigned to them, dedup'd
 * across role and personal assignments (one stepKey contributes once even
 * if both the role and the employee personally reference it). Mirrors the
 * Set-based dedup used by `report-statistics.computeEmployeeWorkScore`.
 */
export function computeEmployeeScores(
  parsed: ParsedReportDto,
  stepScoreByKey: Map<string, number>,
): number[] {
  const rolesByTitle = new Map<string, ParsedRoleDto>()
  for (const role of parsed.roles) {
    rolesByTitle.set(role.title, role)
  }

  return parsed.employees.map((employee) => {
    const role = rolesByTitle.get(employee.roleTitle)
    const stepKeys = new Set<string>()
    if (role) {
      for (const a of role.stepAssignments) {
        stepKeys.add(stepKey(a.criterionTitle, a.subTitle, a.stepOrder))
      }
    }
    for (const a of employee.personalStepAssignments) {
      stepKeys.add(stepKey(a.criterionTitle, a.subTitle, a.stepOrder))
    }
    let total = 0
    for (const key of stepKeys) {
      total += stepScoreByKey.get(key) ?? 0
    }
    return total
  })
}

/**
 * The whole of payload validation: structure **and** cross-field semantics, in
 * one bag, answered as one 400.
 *
 * This is what a channel boundary should call. `assertParsedPayloadIntegrity`
 * alone accepts a payload that is structurally sound and still not a salary
 * report — three of the four mandatory criterion types missing, weights summing
 * to 40%, half the roles unclassified — because those are the rules that used
 * to live inside the workbook parser and so only ever ran on a spreadsheet.
 *
 * Note what the unknown-role and unknown-step checks do NOT cover: they ask
 * whether an assignment points at something real, never whether the required
 * ones are all present. The missing half is the dangerous half — see
 * `parsed-payload-semantics.ts`.
 */
export function assertParsedPayloadValid(
  parsed: ParsedReportDto,
): Map<string, number> {
  assertWithinCapacity(parsed)

  const issues = new PayloadIssueBag()
  const stepScoreByKey = collectParsedPayloadIntegrity(parsed, issues)
  collectParsedPayloadSemantics(parsed, issues)

  if (issues.hasIssues) {
    throw new BadRequestException(issues.messages)
  }

  return stepScoreByKey
}
