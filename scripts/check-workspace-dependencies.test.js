// Run with `node --test scripts/*.test.js`. CI runs it in the deploy-scripts
// job.

const assert = require('node:assert/strict')
const { test } = require('node:test')

const { findUndeclaredDependencies } = require('./check-workspace-dependencies')

const node = (root) => ({ data: { root } })

const graph = (dependencies) => ({
  nodes: {
    app: node('apps/app'),
    logging: node('libs/logging'),
    utils: node('libs/utils'),
  },
  dependencies,
})

const manifests = (byRoot) => (root) => byRoot[root]

const names = {
  'libs/logging': { name: '@dmr.is/logging' },
  'libs/utils': { name: '@dmr.is/utils' },
}

test('passes an import the importer declares', () => {
  const result = findUndeclaredDependencies(
    graph({ app: [{ source: 'app', target: 'logging', type: 'static' }] }),
    manifests({
      ...names,
      'apps/app': { dependencies: { '@dmr.is/logging': '*' } },
    }),
  )

  assert.deepEqual(result, [])
})

test('reports a static or dynamic import the importer does not declare', () => {
  const result = findUndeclaredDependencies(
    graph({
      app: [
        { source: 'app', target: 'logging', type: 'static' },
        { source: 'app', target: 'utils', type: 'dynamic' },
      ],
    }),
    manifests({ ...names, 'apps/app': { dependencies: {} } }),
  )

  assert.deepEqual(
    result.map(({ source, packageName, type }) => [source, packageName, type]),
    [
      ['app', '@dmr.is/logging', 'static'],
      ['app', '@dmr.is/utils', 'dynamic'],
    ],
  )
})

test('accepts the declaration in any dependency field', () => {
  for (const field of [
    'devDependencies',
    'peerDependencies',
    'optionalDependencies',
  ]) {
    const result = findUndeclaredDependencies(
      graph({ app: [{ source: 'app', target: 'logging', type: 'static' }] }),
      manifests({
        ...names,
        'apps/app': { [field]: { '@dmr.is/logging': '*' } },
      }),
    )

    assert.deepEqual(result, [], field)
  }
})

test('skips implicit dependencies and npm packages', () => {
  const result = findUndeclaredDependencies(
    graph({
      app: [
        { source: 'app', target: 'logging', type: 'implicit' },
        { source: 'app', target: 'npm:express', type: 'static' },
      ],
    }),
    manifests({ ...names, 'apps/app': {} }),
  )

  assert.deepEqual(result, [])
})

test('matches the package name, not the Nx project name', () => {
  // The Nx project is `utils`; declaring that name does not count.
  const result = findUndeclaredDependencies(
    graph({ app: [{ source: 'app', target: 'utils', type: 'static' }] }),
    manifests({ ...names, 'apps/app': { dependencies: { utils: '*' } } }),
  )

  assert.equal(result.length, 1)
  assert.equal(result[0].packageName, '@dmr.is/utils')
})

test('throws when a target package has no name to check against', () => {
  assert.throws(
    () =>
      findUndeclaredDependencies(
        graph({ app: [{ source: 'app', target: 'utils', type: 'static' }] }),
        manifests({
          'libs/utils': {},
          'apps/app': { dependencies: {} },
        }),
      ),
    /has no name/,
  )
})
