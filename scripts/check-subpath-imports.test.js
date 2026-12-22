// Run with `node --test scripts/*.test.js`. CI runs it in the deploy-scripts
// job.

const assert = require('node:assert/strict')
const { test } = require('node:test')

const { findSubpathImportProblems, kindOf } = require('./check-subpath-imports')

const app = (imports) => ({
  name: '@dmr.is/app',
  location: 'apps/app',
  imports,
})
const library = (imports) => ({
  name: '@dmr.is/lib',
  location: 'libs/shared/lib',
  imports,
})

const messages = (pkg) =>
  findSubpathImportProblems([pkg]).map(({ key, message }) => [key, message])

test('accepts the Legal Gazette API and web maps as they are', () => {
  for (const location of ['apps/legal-gazette-api', 'apps/legal-gazette-web']) {
    const manifest = require(`../${location}/package.json`)
    assert.ok(manifest.imports, `${location} has "imports"`)
    assert.deepEqual(
      findSubpathImportProblems([
        { name: manifest.name, location, imports: manifest.imports },
      ]),
      [],
    )
  }
})

test('accepts wildcard and exact keys with one extension each', () => {
  assert.deepEqual(
    messages(
      app({
        '#src/components/*': './src/components/*.tsx',
        '#src/lib/*': './src/lib/*.ts',
        '#src/lib/trpc/client/server': './src/lib/trpc/client/server.tsx',
      }),
    ),
    [],
  )
})

test('accepts #lib/* in a library', () => {
  assert.deepEqual(messages(library({ '#lib/*': './src/lib/*' })), [])
})

test('skips packages without "imports"', () => {
  assert.deepEqual(messages(app(undefined)), [])
})

test('rejects a target naming a workspace package', () => {
  assert.deepEqual(messages(app({ '#src/utils': '@dmr.is/utils-shared' })), [
    ['#src/utils', 'target "@dmr.is/utils-shared" does not start with ./src/'],
  ])
})

test('rejects a target outside ./src/', () => {
  assert.deepEqual(messages(app({ '#src/x': './dist/x.js' })), [
    ['#src/x', 'target "./dist/x.js" does not start with ./src/'],
  ])
})

test('rejects a target that climbs out with ..', () => {
  assert.deepEqual(messages(app({ '#src/x': '../other/src/x.ts' })), [
    ['#src/x', 'target "../other/src/x.ts" does not start with ./src/'],
  ])
  assert.deepEqual(messages(app({ '#src/*': './src/../../other/*.ts' })), [
    ['#src/*', 'target "./src/../../other/*.ts" has a .. segment'],
  ])
})

test('rejects a bad target nested in a condition object or array', () => {
  assert.deepEqual(
    messages(
      app({
        '#src/x': {
          node: './src/x.ts',
          default: { import: '@dmr.is/utils-shared' },
        },
        '#src/y': ['./src/y.ts', '../y.ts'],
      }),
    ),
    [
      [
        '#src/x',
        'target "@dmr.is/utils-shared" (condition "default" > "import") does not start with ./src/',
      ],
      [
        '#src/y',
        'target "../y.ts" (condition "[1]") does not start with ./src/',
      ],
    ],
  )
})

test('accepts good targets nested in condition objects, and null', () => {
  assert.deepEqual(
    messages(
      app({
        '#src/x': { node: './src/x.node.ts', default: './src/x.ts' },
        '#src/internal/*': null,
      }),
    ),
    [],
  )
})

test('rejects a non-string target', () => {
  assert.deepEqual(messages(app({ '#src/x': 42 })), [
    ['#src/x', 'target 42 is not a path string'],
  ])
})

test('rejects a #/ key', () => {
  assert.deepEqual(messages(app({ '#/*': './src/*.ts' })), [
    ['#/*', 'uses #/, which TypeScript and Jest reject; use #src/'],
  ])
})

test('rejects the other kind of key prefix', () => {
  assert.deepEqual(messages(app({ '#lib/*': './src/lib/*.ts' })), [
    ['#lib/*', 'does not start with #src/ (app)'],
  ])
  assert.deepEqual(messages(library({ '#src/*': './src/*.ts' })), [
    ['#src/*', 'does not start with #lib/ (library)'],
  ])
})

test('rejects "imports" in a package outside apps/ and libs/', () => {
  assert.deepEqual(
    messages({
      name: '@dmr.is/tool',
      location: 'tools/tool',
      imports: { '#src/*': './src/*.ts' },
    }),
    [
      [
        '#src/*',
        'is in a package outside apps/ and libs/, so its key prefix is unknown',
      ],
    ],
  )
})

test('decides app or library by location', () => {
  assert.equal(kindOf('apps/legal-gazette-web'), 'app')
  assert.equal(kindOf('libs/shared/utils/shared'), 'library')
  assert.equal(kindOf('tools/x'), undefined)
})
