// Run with `node --test scripts/docker/*.test.js`. CI runs it in the
// deploy-scripts job.

const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { test } = require('node:test')

const { missingDependencies } = require('./check-installed-dependencies')

// A node_modules folder holding the given packages, as Yarn lays them out.
const nodeModulesWith = (names) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'check-installed-'))
  for (const name of names) {
    fs.mkdirSync(path.join(dir, name), { recursive: true })
    fs.writeFileSync(
      path.join(dir, name, 'package.json'),
      JSON.stringify({ name, version: '1.0.0' }),
    )
  }
  return dir
}

test('reports a runtime dependency that is not installed', () => {
  const nodeModules = nodeModulesWith(['express', '@nestjs/core'])

  const missing = missingDependencies(
    {
      dependencies: {
        express: '^5.0.0',
        '@nestjs/core': '^11.0.0',
        slugify: '1.6.6',
      },
    },
    nodeModules,
  )

  assert.deepEqual(missing, ['slugify'])
})

test('skips type packages and the bundled @dmr.is workspace libs', () => {
  const missing = missingDependencies(
    {
      dependencies: {
        '@types/lodash': '4.17.7',
        '@dmr.is/logging': '*',
        '@dmr.is/regulations-tools': '1.0.0-next.14',
      },
    },
    nodeModulesWith([]),
  )

  // regulations-tools is a published package, not a workspace lib: the bundle
  // requires it from node_modules.
  assert.deepEqual(missing, ['@dmr.is/regulations-tools'])
})

test('skips the packages the caller installs another way', () => {
  const missing = missingDependencies(
    { dependencies: { 'sequelize-cli': '6.6.2', slugify: '1.6.6' } },
    nodeModulesWith([]),
    ['sequelize-cli'],
  )

  assert.deepEqual(missing, ['slugify'])
})
