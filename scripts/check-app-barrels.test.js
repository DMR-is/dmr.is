// Run with `node --test scripts/*.test.js`. CI runs it in the deploy-scripts
// job.

const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { test } = require('node:test')

const {
  BASELINE,
  findAppBarrels,
  isBarrel,
  isChecked,
} = require('./check-app-barrels')

test('star, namespace, named and type re-exports are a barrel', () => {
  assert.equal(
    isBarrel(
      [
        '// Models',
        "export * from './a'",
        'export * as b from "./b";',
        "export { c, d as e } from './c'",
        'export type {',
        '  F,',
        '  G,',
        "} from './f'",
      ].join('\n'),
    ),
    true,
  )
})

test('importing and re-exporting the names is a barrel too', () => {
  assert.equal(
    isBarrel(
      [
        "import { a } from './a'",
        "import type { B } from './b'",
        'export { a }',
        'export type { B }',
      ].join('\n'),
    ),
    true,
  )
})

test('a file that builds something is not a barrel', () => {
  const messages = fs.readFileSync(
    path.join(__dirname, '../apps/legal-gazette-web/src/lib/messages/index.ts'),
    'utf8',
  )
  assert.equal(isBarrel(messages), false)
  assert.equal(
    isBarrel("export * from './a'\nexport const models = [A, B]"),
    false,
  )
  assert.equal(isBarrel("import { a } from './a'\nexport default a"), false)
})

test('an empty file or one with only imports is not a barrel', () => {
  assert.equal(isBarrel(''), false)
  assert.equal(isBarrel('/* nothing */\n'), false)
  assert.equal(isBarrel("import './polyfills'"), false)
})

test('a re-export inside a comment does not count', () => {
  assert.equal(isBarrel("// export * from './a'\nexport const x = 1"), false)
})

test('checks index files under apps/<app>/src/ only', () => {
  for (const file of [
    'apps/a/src/index.ts',
    'apps/a/src/lib/index.tsx',
    'apps/a/src/models/index.js',
  ]) {
    assert.equal(isChecked(file), true, file)
  }
  for (const file of [
    'apps/a/index.d.ts',
    'apps/a/src/gen/fetch/index.ts',
    'apps/a/src/lib/index.spec.ts',
    'apps/a/src/lib/indexer.ts',
    'libs/shared/x/src/index.ts',
  ]) {
    assert.equal(isChecked(file), false, file)
  }
})

const barrel = "export * from './a'\n"

test("a leading 'use client' or 'use server' does not hide a barrel", () => {
  assert.equal(isBarrel(`'use client'\n\n${barrel}`), true)
  assert.equal(isBarrel(`// note\n"use server";\n${barrel}`), true)
  assert.equal(isBarrel(`'use strict'\n${barrel}`), false)
  assert.equal(isBarrel("'use client'\nexport const x = 1\n"), false)
})

test('reports a barrel missing from the baseline', () => {
  assert.deepEqual(
    findAppBarrels(
      [
        { path: 'apps/a/src/old/index.ts', source: barrel },
        { path: 'apps/a/src/new/index.ts', source: barrel },
        { path: 'apps/a/src/gen/index.ts', source: barrel },
        { path: 'apps/a/src/built/index.ts', source: 'export const x = 1' },
      ],
      ['apps/a/src/old/index.ts'],
    ),
    { added: ['apps/a/src/new/index.ts'], stale: [] },
  )
})

test('reports a baseline entry that is gone or no longer a barrel', () => {
  assert.deepEqual(
    findAppBarrels(
      [{ path: 'apps/a/src/built/index.ts', source: 'export const x = 1' }],
      ['apps/a/src/built/index.ts', 'apps/a/src/deleted/index.ts'],
    ),
    {
      added: [],
      stale: ['apps/a/src/built/index.ts', 'apps/a/src/deleted/index.ts'],
    },
  )
})

test('the baseline is sorted and every entry is a barrel today', () => {
  assert.deepEqual([...BASELINE].sort(), BASELINE)
  for (const file of BASELINE) {
    assert.equal(
      isBarrel(fs.readFileSync(path.join(__dirname, '..', file), 'utf8')),
      true,
      file,
    )
  }
})
