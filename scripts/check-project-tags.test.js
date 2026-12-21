// Run with `node --test scripts/*.test.js`. CI runs it in the deploy-scripts
// job.

const assert = require('node:assert/strict')
const { test } = require('node:test')

const { findTagProblems } = require('./check-project-tags')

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
