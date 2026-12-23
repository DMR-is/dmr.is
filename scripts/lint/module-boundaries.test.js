// Run with `node --test 'scripts/lint/*.test.js'`. CI runs it in the
// constraints job, which installs node_modules; the deploy-scripts job does
// not.
//
// Pins the depConstraints of `@nx/enforce-module-boundaries` with allowed and
// rejected examples. The options come from the config ESLint resolves for a
// real lib file, and the verdict from the same Nx functions the lint rule
// calls, so globs such as `runtime:*` and the rule that every matching
// constraint must pass behave exactly as in lint.

const assert = require('node:assert/strict')
const path = require('node:path')
const { before, test } = require('node:test')

const { ESLint } = require('eslint')
// Internal to Nx, not a public API (checked against @nx/eslint-plugin 22.7.12).
// If an Nx upgrade moves or renames these, this require fails: find where the
// enforce-module-boundaries rule now imports them from and point it there.
const {
  findConstraintsFor,
  hasNoneOfTheseTags,
} = require('@nx/eslint-plugin/src/utils/runtime-lint-utils')

const REPO_ROOT = path.join(__dirname, '..', '..')
// Any linted .ts file works; the rule is set in the root .eslintrc.yml.
const LINTED_FILE = 'libs/shared/constants/src/index.ts'

let depConstraints
before(async () => {
  const config = await new ESLint({ cwd: REPO_ROOT }).calculateConfigForFile(
    LINTED_FILE,
  )
  const rule = config.rules['@nx/enforce-module-boundaries']
  assert.ok(rule, `ESLint applies no module boundary rule to ${LINTED_FILE}`)
  // Valid constraints prove nothing if the rule is switched off or only warns.
  assert.ok(
    rule[0] === 2 || rule[0] === 'error',
    `the module boundary rule must be an error, but its severity is ${JSON.stringify(rule[0])}`,
  )
  depConstraints = rule[1].depConstraints
  assert.ok(
    depConstraints?.length,
    'the module boundary rule has no depConstraints',
  )
})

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
