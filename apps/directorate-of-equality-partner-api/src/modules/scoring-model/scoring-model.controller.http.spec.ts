/**
 * The scoring model routes over real HTTP, through `configureApp`.
 *
 * `scoring-model.controller.spec.ts` calls the handlers directly and so cannot
 * see the pipe on each path parameter. Guards and the service are stubbed.
 */
import request from 'supertest'

import { CanActivate, ExecutionContext } from '@nestjs/common'
import { NestExpressApplication } from '@nestjs/platform-express'
import { Test } from '@nestjs/testing'

import { IScoringModelService } from '@dmr.is/doe-modules/scoring-model'

import { configureApp } from '#src/configure-app'
import { RequireActiveCompanyGuard } from '#src/core/guards/active-company/require-active-company.guard'
import { ApiKeyGuard } from '#src/core/guards/api-key/api-key.guard'
import { RequireApiScopeGuard } from '#src/core/guards/api-key-scope/require-api-scope.guard'
import { ApiKeyThrottlerGuard } from '#src/core/guards/api-key-throttler/api-key-throttler.guard'
import { PartnerCompanyGuard } from '#src/core/guards/partner-company/partner-company.guard'

import { ScoringModelController } from './scoring-model.controller'

const COMPANY = { id: 'company-1' }
const resolvedTenant: CanActivate = {
  canActivate: (ctx: ExecutionContext) => {
    ctx.switchToHttp().getRequest().companyContext = COMPANY
    return true
  },
}
const allow: CanActivate = { canActivate: () => true }

// Sent with a trailing space, which only the pipe removes.
const MODEL = 'mödel 1'
const CRITERION = 'crit#1'
const SUB = 'sub%1'
const ROLE = 'role?1'
const segment = (id: string) => encodeURIComponent(`${id} `)

const model = `/${segment(MODEL)}`
const criterion = `${model}/criteria/${segment(CRITERION)}`
const sub = `${criterion}/sub-criteria/${segment(SUB)}`
const role = `${model}/roles/${segment(ROLE)}`

const text = { title: 't', description: 'd' }

type Method = 'get' | 'post' | 'patch' | 'put' | 'delete'

describe('ScoringModelController over HTTP', () => {
  let app: NestExpressApplication
  const service: Record<string, jest.Mock> = {}

  const routes: [string, Method, string, string[], object | undefined][] = [
    ['getModel', 'get', model, [MODEL], undefined],
    ['deleteModel', 'delete', model, [MODEL], undefined],
    [
      'createCriterion',
      'post',
      `${model}/criteria`,
      [MODEL],
      { ...text, type: 'STRAIN' },
    ],
    ['updateCriterion', 'patch', criterion, [MODEL, CRITERION], {}],
    ['deleteCriterion', 'delete', criterion, [MODEL, CRITERION], undefined],
    [
      'createSubCriterion',
      'post',
      `${criterion}/sub-criteria`,
      [MODEL, CRITERION],
      { ...text, weight: 5 },
    ],
    ['updateSubCriterion', 'patch', sub, [MODEL, CRITERION, SUB], {}],
    ['deleteSubCriterion', 'delete', sub, [MODEL, CRITERION, SUB], undefined],
    [
      'setSteps',
      'put',
      `${sub}/steps`,
      [MODEL, CRITERION, SUB],
      { steps: [{ description: 'a' }, { description: 'b' }] },
    ],
    ['createRole', 'post', `${model}/roles`, [MODEL], { title: 't' }],
    ['updateRole', 'patch', role, [MODEL, ROLE], {}],
    ['deleteRole', 'delete', role, [MODEL, ROLE], undefined],
    [
      'setRoleStepAssignments',
      'put',
      `${role}/step-assignments`,
      [MODEL, ROLE],
      { assignments: [] },
    ],
  ]

  beforeAll(async () => {
    for (const [name] of routes) service[name] = jest.fn()

    const module = await Test.createTestingModule({
      controllers: [ScoringModelController],
      providers: [{ provide: IScoringModelService, useValue: service }],
    })
      .overrideGuard(ApiKeyGuard)
      .useValue(resolvedTenant)
      .overrideGuard(PartnerCompanyGuard)
      .useValue(allow)
      .overrideGuard(RequireApiScopeGuard)
      .useValue(allow)
      .overrideGuard(RequireActiveCompanyGuard)
      .useValue(allow)
      .overrideGuard(ApiKeyThrottlerGuard)
      .useValue(allow)
      .compile()

    app = module.createNestApplication<NestExpressApplication>({
      logger: false,
    })
    configureApp(app)
    await app.init()
  }, 120000)

  afterAll(async () => {
    await app?.close()
  })

  it.each(routes)(
    '%s takes external ids in the path',
    async (name, method, path, ids, body) => {
      service[name].mockResolvedValue({})

      const res = await request(app.getHttpServer())
        [method](`/api/v1/partner/scoring-models${path}`)
        .send(body)

      expect(res.status).toBeLessThan(300)
      expect(service[name].mock.calls[0].slice(0, 1 + ids.length)).toEqual([
        COMPANY,
        ...ids,
      ])
    },
  )
})
