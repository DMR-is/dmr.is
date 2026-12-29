import { ReportCriterionTypeEnum } from '../../report-criterion/models/report-criterion.model'
import { ScoringCriterionDto } from '../dto/scoring-criterion.dto'
import { ScoringRoleDto } from '../dto/scoring-model.dto'
import {
  ScoringModelStatusEnum,
  ScoringValidationScopeEnum,
} from '../dto/scoring-validation.dto'
import { validateScoringModel } from './validate-scoring-model'

type SubSpec = {
  id: string
  title?: string
  weight: number
  stepOrders?: number[]
}

const sub = ({ id, title, weight, stepOrders = [1, 2, 3] }: SubSpec) => ({
  id,
  externalId: null,
  title: title ?? `sub-${id}`,
  description: 'd',
  weight,
  steps: stepOrders.map((stepOrder) => ({
    id: `${id}-step-${stepOrder}`,
    externalId: null,
    stepOrder,
    description: 'þrep',
  })),
})

const criterion = (
  type: ReportCriterionTypeEnum,
  subCriteria: ReturnType<typeof sub>[],
): ScoringCriterionDto => ({
  id: `criterion-${type}`,
  externalId: null,
  type,
  title: String(type),
  description: 'd',
  weight: subCriteria.reduce((t, s) => t + s.weight, 0),
  subCriteria,
})

/**
 * The smallest model that passes every rule: one criterion of each mandatory
 * job-based type, weights totalling 100, contiguous steps, and one role
 * assigned on every job-based sub-criterion.
 */
const validModel = () => {
  const subs = {
    resp: sub({ id: 'r1', weight: 25 }),
    strain: sub({ id: 's1', weight: 25 }),
    cond: sub({ id: 'c1', weight: 25 }),
    comp: sub({ id: 'k1', weight: 25 }),
  }

  const criteria = [
    criterion(ReportCriterionTypeEnum.RESPONSIBILITY, [subs.resp]),
    criterion(ReportCriterionTypeEnum.STRAIN, [subs.strain]),
    criterion(ReportCriterionTypeEnum.CONDITION, [subs.cond]),
    criterion(ReportCriterionTypeEnum.COMPETENCE, [subs.comp]),
  ]

  const roles: ScoringRoleDto[] = [
    {
      id: 'role-1',
      externalId: null,
      title: 'Sérfræðingur',
      stepAssignments: Object.values(subs).map((s) => ({
        subCriterionId: s.id,
        stepId: s.steps[0].id,
      })),
    },
  ]

  return { criteria, roles }
}

const scopesOf = (model: ReturnType<typeof validModel>) =>
  validateScoringModel(model).reasons.map((r) => r.scope)

const messagesOf = (model: ReturnType<typeof validModel>) =>
  validateScoringModel(model).reasons.map((r) => r.message)

describe('validateScoringModel', () => {
  it('accepts the smallest complete model', () => {
    const result = validateScoringModel(validModel())

    expect(result.status).toBe(ScoringModelStatusEnum.VALID)
    expect(result.reasons).toEqual([])
  })

  it('reports an empty model against every rule it can, not just the first', () => {
    const result = validateScoringModel({ criteria: [], roles: [] })

    expect(result.status).toBe(ScoringModelStatusEnum.INVALID)
    // Four missing mandatory types, "no sub-criteria" and "at least one job" —
    // a first-time integration learns all of it in one round trip.
    expect(result.reasons).toHaveLength(6)
    expect(
      result.reasons.filter(
        (r) => r.scope === ScoringValidationScopeEnum.CRITERIA,
      ),
    ).toHaveLength(4)
  })

  describe('mandatory criterion types', () => {
    it.each([
      ReportCriterionTypeEnum.RESPONSIBILITY,
      ReportCriterionTypeEnum.STRAIN,
      ReportCriterionTypeEnum.CONDITION,
      ReportCriterionTypeEnum.COMPETENCE,
    ])('names %s when no criterion carries that type', (missing) => {
      const model = validModel()
      model.criteria = model.criteria.filter((c) => c.type !== missing)

      expect(messagesOf(model)).toEqual(
        expect.arrayContaining([expect.stringContaining(missing)]),
      )
    })

    // Two criteria of one type are fine — but only with distinct titles. The
    // filing gate rejects duplicate criterion titles, so the original version of
    // this test asserted something that could never be filed: it reused the type
    // name as the title and the backstop now catches it.
    it('is satisfied by the type, so two criteria of one type are fine', () => {
      const model = validModel()
      const extra = criterion(ReportCriterionTypeEnum.RESPONSIBILITY, [])
      extra.id = 'criterion-second-responsibility'
      extra.title = 'Aukaábyrgð'
      model.criteria.push(extra)

      expect(scopesOf(model)).not.toContain(ScoringValidationScopeEnum.CRITERIA)
    })

    it('refuses two criteria sharing a title, which the filing rejects', () => {
      const model = validModel()
      const extra = criterion(ReportCriterionTypeEnum.RESPONSIBILITY, [])
      extra.id = 'criterion-second-responsibility'
      model.criteria.push(extra) // title collides with the existing one

      expect(validateScoringModel(model).status).toBe(
        ScoringModelStatusEnum.INVALID,
      )
    })

    // MAX_CRITERIA is 5, and four mandatory types plus one personal already sit
    // at the cap — so a company that splits a criterion in two is over it.
    it('refuses a model over the criterion ceiling', () => {
      const model = validModel()
      for (const [i, type] of [
        ReportCriterionTypeEnum.PERSONAL,
        ReportCriterionTypeEnum.STRAIN,
      ].entries()) {
        const extra = criterion(type, [])
        extra.id = `criterion-extra-${i}`
        extra.title = `Auka ${i}`
        model.criteria.push(extra)
      }

      expect(validateScoringModel(model).status).toBe(
        ScoringModelStatusEnum.INVALID,
      )
    })

    it('refuses two jobs sharing a title, which the filing rejects', () => {
      const model = validModel()
      model.roles.push({
        ...model.roles[0],
        id: 'role-2',
        externalId: null,
      })

      expect(validateScoringModel(model).status).toBe(
        ScoringModelStatusEnum.INVALID,
      )
    })

    it('refuses more than one personal criterion', () => {
      const model = validModel()
      const p1 = criterion(ReportCriterionTypeEnum.PERSONAL, [])
      const p2 = criterion(ReportCriterionTypeEnum.PERSONAL, [])
      p1.id = 'personal-1'
      p2.id = 'personal-2'
      model.criteria.push(p1, p2)

      expect(messagesOf(model)).toEqual(
        expect.arrayContaining([
          expect.stringContaining('einstaklingsbundið viðmið'),
        ]),
      )
    })
  })

  describe('weights', () => {
    it('sums sub-criteria across the whole model, not within each criterion', () => {
      // 40 + 20 + 20 + 20 = 100 overall, while no single criterion is at 100.
      const model = validModel()
      model.criteria[0].subCriteria[0].weight = 40
      model.criteria[1].subCriteria[0].weight = 20
      model.criteria[2].subCriteria[0].weight = 20
      model.criteria[3].subCriteria[0].weight = 20

      expect(validateScoringModel(model).status).toBe(
        ScoringModelStatusEnum.VALID,
      )
    })

    it('reports the running total when it is over', () => {
      const model = validModel()
      model.criteria[0].subCriteria[0].weight = 35

      expect(messagesOf(model)).toEqual(
        expect.arrayContaining([expect.stringContaining('110')]),
      )
    })

    it('reports the running total when it is under', () => {
      const model = validModel()
      model.criteria[0].subCriteria[0].weight = 15

      expect(messagesOf(model)).toEqual(
        expect.arrayContaining([expect.stringContaining('90')]),
      )
    })

    it('tolerates floating-point drift within the epsilon', () => {
      const model = validModel()
      model.criteria[0].subCriteria[0].weight = 25.005

      expect(validateScoringModel(model).status).toBe(
        ScoringModelStatusEnum.VALID,
      )
    })

    it('says the model has nothing to score when it has no sub-criteria', () => {
      const model = validModel()
      model.criteria = model.criteria.map((c) => ({ ...c, subCriteria: [] }))
      model.roles = [
        {
          id: 'role-1',
          externalId: null,
          title: 'Sérfræðingur',
          stepAssignments: [],
        },
      ]

      expect(scopesOf(model)).toContain(ScoringValidationScopeEnum.SUB_CRITERIA)
    })
  })

  describe('steps', () => {
    it('requires a sub-criterion to have a scale at all', () => {
      const model = validModel()
      model.criteria[0].subCriteria[0].steps = []

      expect(messagesOf(model)).toEqual(
        expect.arrayContaining([expect.stringContaining('engin þrep')]),
      )
    })

    // The score is (stepOrder / numSteps) x weight x SCORE_FACTOR, so a gap
    // puts the top step above the scale's own maximum: orders 1, 2 and 5 give
    // three steps and a last step scoring 5/3 of what it should.
    it('refuses orders that are not contiguous from 1', () => {
      const model = validModel()
      model.criteria[0].subCriteria[0] = sub({
        id: 'r1',
        weight: 25,
        stepOrders: [1, 2, 5],
      })

      expect(messagesOf(model)).toEqual(
        expect.arrayContaining([expect.stringContaining('samfelld frá 1')]),
      )
    })

    it('refuses a scale that does not start at 1', () => {
      const model = validModel()
      model.criteria[0].subCriteria[0] = sub({
        id: 'r1',
        weight: 25,
        stepOrders: [2, 3, 4],
      })

      expect(scopesOf(model)).toContain(ScoringValidationScopeEnum.STEPS)
    })

    it('refuses a scale shorter than the filing allows', () => {
      const model = validModel()
      model.criteria[0].subCriteria[0] = sub({
        id: 'r1',
        weight: 25,
        stepOrders: [1],
      })

      expect(messagesOf(model)).toEqual(
        expect.arrayContaining([expect.stringContaining('leyfilegt bil er')]),
      )
    })

    it('refuses a scale longer than the filing allows', () => {
      const model = validModel()
      model.criteria[0].subCriteria[0] = sub({
        id: 'r1',
        weight: 25,
        stepOrders: [1, 2, 3, 4, 5, 6, 7, 8, 9],
      })

      expect(messagesOf(model)).toEqual(
        expect.arrayContaining([expect.stringContaining('leyfilegt bil er')]),
      )
    })

    // 2..8 inclusive, matching `assertParsedPayloadIntegrity`. A scale this
    // validator accepts must never be refused at submit for its length.
    it.each([2, 8])('accepts a scale of %i steps', (n) => {
      const model = validModel()
      model.criteria[0].subCriteria[0] = sub({
        id: 'r1',
        weight: 25,
        stepOrders: Array.from({ length: n }, (_, i) => i + 1),
      })

      expect(scopesOf(model)).not.toContain(ScoringValidationScopeEnum.STEPS)
    })

    it('accepts contiguous orders given out of sequence', () => {
      const model = validModel()
      model.criteria[0].subCriteria[0] = sub({
        id: 'r1',
        weight: 25,
        stepOrders: [3, 1, 2],
      })

      expect(scopesOf(model)).not.toContain(ScoringValidationScopeEnum.STEPS)
    })
  })

  describe('role assignments', () => {
    it('names each job-based sub-criterion a role is not assigned on', () => {
      const model = validModel()
      model.roles[0].stepAssignments = model.roles[0].stepAssignments.slice(1)

      const reasons = validateScoringModel(model).reasons.filter(
        (r) => r.scope === ScoringValidationScopeEnum.ROLE_ASSIGNMENTS,
      )

      expect(reasons).toHaveLength(1)
      expect(reasons[0].message).toContain('Sérfræðingur')
    })

    // A role owns the job-based criteria; the personal ones are scored per
    // employee, so a role must never be assigned on them.
    it('refuses a role assigned onto a personal sub-criterion', () => {
      const model = validModel()
      const personalSub = sub({ id: 'p1', weight: 0 })
      const personal = criterion(ReportCriterionTypeEnum.PERSONAL, [
        personalSub,
      ])
      model.criteria.push(personal)
      model.roles[0].stepAssignments.push({
        subCriterionId: personalSub.id,
        stepId: personalSub.steps[0].id,
      })

      expect(messagesOf(model)).toEqual(
        expect.arrayContaining([
          // The filing gate's wording, since the rule is now run rather than
          // restated: a job is only scored on job-based criteria.
          expect.stringContaining(
            'störf eru aðeins metin á starfsbundin viðmið',
          ),
        ]),
      )
    })

    it('does not require a role to be assigned on personal sub-criteria', () => {
      const model = validModel()
      const personalSub = sub({ id: 'p1', weight: 0 })
      model.criteria.push(
        criterion(ReportCriterionTypeEnum.PERSONAL, [personalSub]),
      )

      expect(scopesOf(model)).not.toContain(
        ScoringValidationScopeEnum.ROLE_ASSIGNMENTS,
      )
    })

    it('checks every role, not only the first', () => {
      const model = validModel()
      model.roles.push({
        id: 'role-2',
        externalId: null,
        title: 'Deildarstjóri',
        stepAssignments: [],
      })

      const messages = messagesOf(model)
      expect(messages.filter((m) => m.includes('Deildarstjóri'))).toHaveLength(
        4,
      )
      expect(messages.filter((m) => m.includes('Sérfræðingur'))).toHaveLength(0)
    })

    it('says the model has no jobs when it has sub-criteria but no roles', () => {
      const model = validModel()
      model.roles = []

      expect(scopesOf(model)).toContain(ScoringValidationScopeEnum.ROLES)
    })

    // The case that made the early-return version of the backstop worse than
    // no backstop: deleting a criterion leaves its jobs dangling, and the
    // expansion refused — hiding the missing-mandatory-type reason entirely.
    it('still reports the missing type when deleting a criterion strands its assignments', () => {
      const model = validModel()
      model.criteria = model.criteria.filter(
        (c) => c.type !== ReportCriterionTypeEnum.COMPETENCE,
      )

      const messages = messagesOf(model)
      expect(messages).toEqual(
        expect.arrayContaining([expect.stringContaining('COMPETENCE')]),
      )
      expect(messages).toEqual(
        expect.arrayContaining([
          expect.stringContaining('er ekki lengur til í starfsmatinu'),
        ]),
      )
    })
  })

  // Sub-criterion titles are not unique across criteria, and a model built from
  // the catalog will often repeat one. Without the parent, four reasons read
  // identically and name nothing a caller can act on.
  it('names the parent criterion so duplicate sub-criterion titles stay distinct', () => {
    const model = validModel()
    for (const c of model.criteria) {
      c.subCriteria[0].title = 'Menntun'
    }
    model.roles[0].stepAssignments = []

    const messages = messagesOf(model).filter((m) =>
      m.includes('vantar úthlutun'),
    )

    expect(messages).toHaveLength(4)
    expect(new Set(messages).size).toBe(4)
    expect(messages).toEqual(
      expect.arrayContaining([
        expect.stringContaining('RESPONSIBILITY / Menntun'),
      ]),
    )
  })

  // The pipeline keys on (criterionTitle, subTitle), so a duplicate pair would
  // collapse two rows onto one key. Caught here rather than by the expansion
  // throwing at filing.
  it('refuses two sub-criteria sharing both titles', () => {
    const model = validModel()
    model.criteria[0].subCriteria.push({
      ...model.criteria[0].subCriteria[0],
      id: 'duplicate',
      externalId: null,
      weight: 0,
    })

    expect(messagesOf(model)).toEqual(
      expect.arrayContaining([expect.stringContaining('einkvæm')]),
    )
  })

  // The criterion's weight is derived from every sub-criterion, the duplicate
  // included. Dropping the duplicate for the gate made CRITERIA count its weight
  // and SUB_CRITERIA not, so one model showed two totals.
  it('reports one total for both weight checks when a title is duplicated', () => {
    const model = validModel()
    const duplicate = {
      ...model.criteria[0].subCriteria[0],
      id: 'duplicate',
      externalId: null,
      weight: 1.2345,
      steps: [
        {
          id: 'duplicate-step-1',
          externalId: null,
          stepOrder: 1,
          description: 'þrep',
        },
      ],
    }
    model.criteria[0].subCriteria.push(duplicate)
    model.criteria[0].weight += duplicate.weight
    model.roles[0].stepAssignments.push({
      subCriterionId: duplicate.id,
      stepId: duplicate.steps[0].id,
    })

    const totals = messagesOf(model).filter((m) => m.includes('leggst saman'))

    expect(totals).toEqual([
      'Vægi viðmiða leggst saman í 101.2345%, á að vera 100%',
      'Vægi undirviðmiða leggst saman í 101.2345%, á að vera 100%',
    ])
    expect(messagesOf(model)).not.toEqual(
      expect.arrayContaining([expect.stringContaining('ekki lengur til')]),
    )
  })

  // The gate-only rename must not collide with a title the employer wrote, nor
  // leak into a message: `A`, `A` and `A (2)` is one duplicate, not two.
  it('renames a duplicate for the gate without clashing with a real title', () => {
    const model = validModel()
    const [original] = model.criteria[0].subCriteria
    model.criteria[0].subCriteria.push(
      { ...original, id: 'duplicate', externalId: null, weight: 0, steps: [] },
      {
        ...original,
        id: 'real',
        externalId: null,
        title: `${original.title} (2)`,
        weight: 0,
      },
    )

    const messages = messagesOf(model)

    expect(messages.filter((m) => m.includes('einkvæm'))).toEqual([
      `Tvö undirviðmið heita „RESPONSIBILITY / ${original.title}“; heitin verða að vera einkvæm`,
    ])
    expect(messages.some((m) => m.includes('\u0000'))).toBe(false)
  })

  it('allows the same sub-criterion title under two different criteria', () => {
    const model = validModel()
    model.criteria[0].subCriteria[0].title = 'Menntun'
    model.criteria[1].subCriteria[0].title = 'Menntun'

    expect(messagesOf(model)).not.toEqual(
      expect.arrayContaining([expect.stringContaining('einkvæm')]),
    )
  })

  it('caps the reason list so a pathological model cannot flood the response', () => {
    const many = Array.from({ length: 400 }, (_, i) =>
      sub({ id: `s${i}`, weight: 0.25, stepOrders: [] }),
    )
    const model = validModel()
    model.criteria[0].subCriteria = many

    expect(validateScoringModel(model).reasons.length).toBeLessThanOrEqual(200)
  })

  // The cap existed but nothing pinned what happens at it. A truncated list that
  // did not say so is worse than a long one: a caller fixes all 200, re-reads,
  // and is refused again with no indication that more was ever hidden.
  describe('when there are more reasons than the response may carry', () => {
    // 60 jobs with no assignments at all: four job-based sub-criteria each, so
    // 240 reasons — comfortably past the 200 cap, and under MAX_ROLES (100) so
    // no "too many jobs" reason joins them and changes the count.
    const floodedModel = () => {
      const model = validModel()

      model.roles = Array.from({ length: 60 }, (_, i) => ({
        id: `role-${i}`,
        externalId: null,
        title: `Starf ${i}`,
        stepAssignments: [],
      }))

      return model
    }

    it('caps the list rather than returning all of them', () => {
      // 240 faults exist; the response carries far fewer. The exact figure is
      // set by the filing gate's own cap, which fills first — what matters is
      // that it is bounded and that the last slot says so.
      const reasons = validateScoringModel(floodedModel()).reasons

      expect(reasons.length).toBeLessThan(240)
      expect(reasons.length).toBeLessThanOrEqual(200)
    })

    // The regression this pair was written for: the gate reports its own
    // truncation in an issue scoped REPORT, which the model-level scope filter
    // drops. The fact has to cross that filter even though the sentence does not.
    it('still says so when it was the filing gate that filled up', () => {
      const messages = validateScoringModel(floodedModel()).reasons.map(
        (r) => r.message,
      )

      expect(
        messages.filter((m) => /listinn er styttur/i.test(m)),
      ).toHaveLength(1)
    })

    it('spends the last slot saying the list was cut short', () => {
      const reasons = validateScoringModel(floodedModel()).reasons
      const last = reasons[reasons.length - 1]

      expect(last.message).toMatch(/listinn er styttur/i)
      // MODEL, not CRITERIA: the notice is about the response, not about any
      // region of the model, and CRITERIA's documented meanings are exhaustive.
      expect(last.scope).toBe(ScoringValidationScopeEnum.MODEL)
    })

    it('leaves the notice off a list that fits', () => {
      const messages = messagesOf(validModel())

      expect(messages.some((m) => /listinn er styttur/i.test(m))).toBe(false)
    })
  })
})
