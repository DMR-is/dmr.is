// Run with `node --test scripts/*.test.js`. CI runs it in the deploy-scripts
// job.
//
// Pins the depConstraints of `@nx/enforce-module-boundaries` in .eslintrc.yml
// with allowed and rejected examples. The verdict comes from the same Nx
// functions the lint rule calls, so globs such as `runtime:*` and the rule
// that every matching constraint must pass behave exactly as in lint.

const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { test } = require('node:test')

// The parser ESLint 8 itself reads .eslintrc.yml with.
const yaml = require('js-yaml')
const {
  findConstraintsFor,
  hasNoneOfTheseTags,
} = require('@nx/eslint-plugin/src/utils/runtime-lint-utils')

const loadDepConstraints = () => {
  const config = yaml.load(
    fs.readFileSync(path.join(__dirname, '..', '.eslintrc.yml'), 'utf8'),
  )
  for (const override of config.overrides ?? []) {
    const rule = override.rules?.['@nx/enforce-module-boundaries']
    if (rule) return rule[1].depConstraints
  }
  throw new Error('.eslintrc.yml has no @nx/enforce-module-boundaries rule')
}

const depConstraints = loadDepConstraints()

const project = (scope, runtime) => ({
  data: { tags: [`scope:${scope}`, `runtime:${runtime}`] },
})

// Returns the source tags of every matching constraint the import breaks, as
// the lint rule would report them. Empty means the import is allowed.
const violations = (source, target) => {
  const constraints = findConstraintsFor(depConstraints, source)
  assert.ok(
    constraints.length > 0,
    `no constraint matches tags ${source.data.tags.join(', ')}`,
  )
  return constraints
    .filter(
      ({ onlyDependOnLibsWithTags: tags }) =>
        tags?.length && hasNoneOfTheseTags(target, tags),
    )
    .map(({ sourceTag }) => sourceTag)
}

// [source scope, source runtime, target scope, target runtime, allowed]
const CASES = [
  ['lg', 'server', 'shared', 'server', true],
  ['lg', 'server', 'doe', 'server', false],
  ['ojoi', 'server', 'ojoi', 'server', true],
  ['doe', 'server', 'lg', 'server', false],
  ['regulations', 'server', 'shared', 'server', true],
  ['shared', 'server', 'shared', 'server', true],
  ['shared', 'server', 'lg', 'universal', false],
  ['shared', 'browser', 'shared', 'universal', true],
  ['shared', 'browser', 'shared', 'mixed', true],
  ['shared', 'browser', 'shared', 'server', false],
  ['shared', 'server', 'shared', 'mixed', true],
  ['shared', 'server', 'shared', 'browser', false],
  ['shared', 'universal', 'shared', 'universal', true],
  ['shared', 'universal', 'shared', 'mixed', false],
  ['lg', 'mixed', 'shared', 'server', true],
  ['lg', 'mixed', 'shared', 'browser', true],
  ['shared', 'tooling', 'shared', 'server', true],
  // Both constraints must pass: a good runtime does not excuse a bad scope.
  ['lg', 'mixed', 'doe', 'server', false],
]

for (const [fromScope, fromRuntime, toScope, toRuntime, allowed] of CASES) {
  const name = `scope:${fromScope} runtime:${fromRuntime} -> scope:${toScope} runtime:${toRuntime}`

  test(`${name} is ${allowed ? 'allowed' : 'rejected'}`, () => {
    const broken = violations(
      project(fromScope, fromRuntime),
      project(toScope, toRuntime),
    )
    if (allowed) {
      assert.deepEqual(
        broken,
        [],
        `${name} should be allowed, but breaks the ${broken.join(' and ')} constraint`,
      )
    } else {
      assert.notDeepEqual(
        broken,
        [],
        `${name} should be rejected, but every matching constraint allows it`,
      )
    }
  })
}
