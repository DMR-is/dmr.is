// Run with `node --test scripts/*.test.js`. CI runs it in the deploy-scripts
// job.

const assert = require('node:assert/strict')
const { test } = require('node:test')

const {
  extractEnvReads,
  findUndeclaredEnvReads,
  isScanned,
  parseSchema,
  resolveDeclared,
  stripComments,
} = require('./check-env-schema')

const names = (source) => extractEnvReads(source).map(({ name }) => name)

test('reads dot and bracket access', () => {
  assert.deepEqual(
    names(
      [
        'const a = process.env.ALPHA',
        "const b = process.env['BRAVO']",
        'const c = process.env["CHARLIE"]',
        'const d = process.env[`DELTA`]',
      ].join('\n'),
    ),
    ['ALPHA', 'BRAVO', 'CHARLIE', 'DELTA'],
  )
})

test('resolves a computed key bound to a string constant in the file', () => {
  assert.deepEqual(
    names(
      "const SECRET_VAR = 'HMAC_SECRET'\nconst s = process.env[SECRET_VAR]",
    ),
    ['HMAC_SECRET'],
  )
})

test('skips a computed key it cannot resolve', () => {
  assert.deepEqual(names('for (const key of keys) process.env[key]'), [])
})

test('reads destructuring, with defaults and renames, but not rest', () => {
  assert.deepEqual(
    names(
      [
        'const {',
        '  NODE_ENV: nodeEnv = "development",',
        "  BUCKET = '',",
        '  API_SERVER,',
        '  ...rest',
        '} = process.env',
      ].join('\n'),
    ),
    ['NODE_ENV', 'BUCKET', 'API_SERVER'],
  )
})

test('a comma or brace inside a default is not syntax', () => {
  assert.deepEqual(
    extractEnvReads(
      [
        "const { SCOPES = 'openid,profile', SHAPE = '{a}',",
        '  LAST } = process.env',
      ].join('\n'),
    ),
    [
      { name: 'SCOPES', line: 1 },
      { name: 'SHAPE', line: 1 },
      { name: 'LAST', line: 2 },
    ],
  )
})

test('reads through optional chaining', () => {
  assert.deepEqual(names("process.env?.ALPHA ?? process.env?.['BRAVO']"), [
    'ALPHA',
    'BRAVO',
  ])
})

test('does not treat destructuring of a property as a read of process.env', () => {
  assert.deepEqual(names('const { A } = process.env.NESTED'), ['NESTED'])
})

test('reports the line of each read', () => {
  assert.deepEqual(
    extractEnvReads('\n\nconst { A,\n  B } = process.env\nprocess.env.C'),
    [
      { name: 'A', line: 3 },
      { name: 'B', line: 4 },
      { name: 'C', line: 5 },
    ],
  )
})

test('ignores reads in comments but not in strings', () => {
  assert.deepEqual(
    names(
      [
        '// process.env.LINE_COMMENT',
        '/* process.env.BLOCK',
        '   process.env.COMMENT */',
        "const url = 'http://x' + process.env.REAL",
      ].join('\n'),
    ),
    ['REAL'],
  )
  assert.equal(
    stripComments("'//not a comment' // gone"),
    "'//not a comment'        ",
  )
})

test('parses declarations and a multi-line pick list', () => {
  assert.deepEqual(
    parseSchema(
      [
        '# Intro prose',
        '# @defaultRequired=infer',
        '# @import(../../, pick=[',
        '#   AWS_*,',
        '#   NODE_ENV',
        '# ])',
        '# ---',
        '# @public',
        'PORT=',
        'lowercase=ignored',
        'SECRET=',
      ].join('\n'),
    ),
    {
      declared: ['PORT', 'SECRET'],
      imports: [{ path: '../../', pick: ['AWS_*', 'NODE_ENV'] }],
    },
  )
})

const ROOT = 'AWS_REGION=\nAWS_BUCKET=\nNODE_ENV=\nDB_HOST=\nUNPICKED=\n'
const appSchema = (pick, own = '') =>
  `# @import(../../, pick=[${pick}])\n# ---\n${own}`

test('only picked names cross an import; a trailing * picks a prefix', () => {
  const schemas = {
    '.env.schema': ROOT,
    'apps/a/.env.schema': appSchema('AWS_*, NODE_ENV', 'OWN=\n'),
  }
  assert.deepEqual([...resolveDeclared(schemas, 'apps/a/.env.schema')].sort(), [
    'AWS_BUCKET',
    'AWS_REGION',
    'NODE_ENV',
    'OWN',
  ])
})

test('an import without pick brings in everything', () => {
  const schemas = {
    '.env.schema': ROOT,
    'apps/a/.env.schema': '# @import(../../)\n# ---\nOWN=\n',
  }
  assert.equal(resolveDeclared(schemas, 'apps/a/.env.schema').size, 6)
})

const check = (files, schemas) =>
  findUndeclaredEnvReads({ files, schemas, allowed: { HOME: 'os' } }).map(
    ({ file, name, scope }) => [file, name, scope],
  )

test("an app read must be in that app's schema set", () => {
  const schemas = {
    '.env.schema': ROOT,
    'apps/a/.env.schema': appSchema('DB_HOST', 'A_ONLY=\n'),
    'apps/b/.env.schema': appSchema('NODE_ENV', 'B_ONLY=\n'),
  }
  assert.deepEqual(
    check(
      [
        {
          path: 'apps/a/src/main.ts',
          source: [
            'process.env.A_ONLY',
            'process.env.DB_HOST',
            'process.env.B_ONLY',
            'process.env.UNPICKED',
            'process.env.HOME',
          ].join('\n'),
        },
      ],
      schemas,
    ),
    [
      ['apps/a/src/main.ts', 'B_ONLY', 'a'],
      ['apps/a/src/main.ts', 'UNPICKED', 'a'],
    ],
  )
})

test('a library read must be in any schema, the root one included', () => {
  const schemas = {
    '.env.schema': ROOT,
    'apps/a/.env.schema': appSchema('DB_HOST', 'A_ONLY=\n'),
  }
  assert.deepEqual(
    check(
      [
        {
          path: 'libs/shared/x/src/index.ts',
          source:
            'process.env.A_ONLY\nprocess.env.UNPICKED\nprocess.env.FOO_BAR',
        },
      ],
      schemas,
    ),
    [['libs/shared/x/src/index.ts', 'FOO_BAR', 'libs']],
  )
})

test('an app without a schema is reported', () => {
  assert.deepEqual(
    check([{ path: 'apps/c/src/main.ts', source: 'process.env.X' }], {
      '.env.schema': ROOT,
    }),
    [['apps/c/src/main.ts', undefined, 'c']],
  )
})

test('skips tests, jest setup and generated clients', () => {
  for (const file of [
    'apps/a/src/x.spec.ts',
    'apps/a/src/x.test.tsx',
    'apps/a/test/app.e2e-spec.ts',
    'apps/a/src/__tests__/x.ts',
    'apps/a/jest.config.ts',
    'apps/a/src/test-env.ts',
    'apps/a/src/gen/fetch/runtime.ts',
    'apps/a/README.md',
  ]) {
    assert.equal(isScanned(file), false, file)
  }
  for (const file of [
    'apps/a/src/main.ts',
    'apps/a/next.config.js',
    'apps/a/db/migrations/m-20260101-x.js',
    'libs/shared/x/src/index.tsx',
  ]) {
    assert.equal(isScanned(file), true, file)
  }
})
