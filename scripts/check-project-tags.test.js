// Run with `node --test scripts/*.test.js`. CI runs it in the deploy-scripts
// job.

const assert = require('node:assert/strict')
const { test } = require('node:test')

const {
  findNameProblems,
  findTagProblems,
  NAME_BASELINE,
} = require('./check-project-tags')

const VALID_TAGS = ['scope:lg', 'runtime:server', 'type:domain']

const graph = (data) => ({
  nodes: {
    lib: {
      data: {
        root: 'libs/lib',
        tags: VALID_TAGS,
        metadata: { description: 'A library' },
        ...data,
      },
    },
  },
  dependencies: {},
})

const messages = (data) =>
  findTagProblems(graph(data)).map(({ project, message }) => [project, message])

test('passes a project with one known tag per prefix and a description', () => {
  assert.deepEqual(messages({}), [])
})

test('reports a missing prefix', () => {
  assert.deepEqual(messages({ tags: ['scope:lg', 'type:domain'] }), [
    [
      'lib',
      'has 0 runtime: tags, needs exactly one of browser, server, universal, mixed, tooling',
    ],
  ])
})

test('reports two tags with the same prefix', () => {
  assert.deepEqual(messages({ tags: [...VALID_TAGS, 'scope:shared'] }), [
    [
      'lib',
      'has 2 scope: tags (lg, shared), needs exactly one of lg, ojoi, doe, regulations, shared',
    ],
  ])
})

test('reports an unknown value', () => {
  assert.deepEqual(
    messages({ tags: ['scope:lg', 'runtime:server', 'type:service'] }),
    [
      [
        'lib',
        'has unknown tag type:service, needs one of app, domain, ui, integration, platform, util, testing, tooling',
      ],
    ],
  )
})

test('reports a missing or blank description', () => {
  for (const metadata of [undefined, {}, { description: '  ' }]) {
    assert.deepEqual(messages({ metadata }), [
      ['lib', 'has no metadata.description'],
    ])
  }
})

test('ignores tags with other prefixes', () => {
  assert.deepEqual(
    messages({ tags: [...VALID_TAGS, 'npm:private', 'platform'] }),
    [],
  )
})

test('reports a project with no tags at all once per prefix', () => {
  assert.equal(messages({ tags: undefined }).length, 3)
})

const nameGraph = (projects) => ({
  nodes: Object.fromEntries(
    Object.entries(projects).map(([project, packageName]) => [
      project,
      {
        data: {
          root: `libs/${project}`,
          metadata: packageName === undefined ? {} : { js: { packageName } },
        },
      },
    ]),
  ),
  dependencies: {},
})

const nameMessages = (projects, baseline = {}) =>
  findNameProblems(nameGraph(projects), baseline).map(
    ({ project, message }) => [project, message],
  )

test('passes a project named after its package', () => {
  assert.deepEqual(nameMessages({ constants: '@dmr.is/constants' }), [])
})

test('reports a project that does not follow its package name', () => {
  assert.deepEqual(nameMessages({ 'shared-constants': '@dmr.is/constants' }), [
    [
      'shared-constants',
      'does not follow its package name @dmr.is/constants; name the project constants',
    ],
  ])
})

test('tells an app to rename its package, not the project', () => {
  const apps = nameGraph({ 'doe-api': '@dmr.is/directorate-of-equality-api' })
  apps.nodes['doe-api'].data.projectType = 'application'
  assert.deepEqual(
    findNameProblems(apps, {}).map(({ project, message }) => [
      project,
      message,
    ]),
    [
      [
        'doe-api',
        'does not follow its package name @dmr.is/directorate-of-equality-api; name the package @dmr.is/doe-api',
      ],
    ],
  )
})

test('reports a project whose name carries the scope', () => {
  assert.deepEqual(nameMessages({ '@dmr.is/apm': '@dmr.is/apm' }), [
    [
      '@dmr.is/apm',
      'does not follow its package name @dmr.is/apm; name the project apm',
    ],
  ])
})

test('reports a package outside the @dmr.is scope', () => {
  assert.deepEqual(nameMessages({ api: 'api' }), [
    [
      'api',
      'has package name api, outside the @dmr.is/ scope; name the package @dmr.is/api',
    ],
  ])
})

test('reports a project without a package name', () => {
  assert.deepEqual(nameMessages({ api: undefined }), [
    [
      'api',
      'has no package name; give libs/api/package.json a "name" of @dmr.is/api',
    ],
  ])
})

test('passes a baselined mismatch with its listed package name', () => {
  assert.deepEqual(
    nameMessages(
      { 'shared-constants': '@dmr.is/constants', api: 'api' },
      { 'shared-constants': '@dmr.is/constants', api: 'api' },
    ),
    [],
  )
})

test('reports a baseline entry whose project now matches', () => {
  assert.deepEqual(
    nameMessages(
      { constants: '@dmr.is/constants' },
      { constants: '@dmr.is/old-constants' },
    ),
    [
      [
        'constants',
        'now matches its package name @dmr.is/constants; remove it from NAME_BASELINE in scripts/check-project-tags.js',
      ],
    ],
  )
})

test('reports a baseline entry whose package name changed', () => {
  assert.deepEqual(
    nameMessages(
      { 'shared-constants': '@dmr.is/consts' },
      { 'shared-constants': '@dmr.is/constants' },
    ),
    [
      [
        'shared-constants',
        'has package name @dmr.is/consts, but NAME_BASELINE lists @dmr.is/constants; name the project consts and remove it from NAME_BASELINE in scripts/check-project-tags.js',
      ],
    ],
  )
})

test('reports a baseline entry whose project no longer exists', () => {
  assert.deepEqual(
    nameMessages(
      { constants: '@dmr.is/constants' },
      { 'shared-constants': '@dmr.is/constants' },
    ),
    [
      [
        'shared-constants',
        'is not a workspace project; remove it from NAME_BASELINE in scripts/check-project-tags.js',
      ],
    ],
  )
})

test('every baseline entry is a real mismatch', () => {
  const projects = Object.fromEntries(
    Object.entries(NAME_BASELINE).map(([project, packageName]) => [
      project,
      packageName,
    ]),
  )
  assert.deepEqual(nameMessages(projects, NAME_BASELINE), [])
})
