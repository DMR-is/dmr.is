// Run with `node --test scripts/*.test.js`. CI runs it in the deploy-scripts
// job.

const assert = require('node:assert/strict')
const { execFileSync } = require('node:child_process')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { test } = require('node:test')

const {
  FOLDERS,
  addedSince,
  findMigrationNameProblems,
  isRealDate,
} = require('./check-migration-names')

const OJ = 'apps/official-journal-api/migrations'
const LG = 'apps/legal-gazette-api/db/migrations'
const DOE = 'apps/directorate-of-equality-api/db/migrations'

const problems = (...files) =>
  findMigrationNameProblems(files).map(({ file, message }) => [file, message])

test('every configured folder exists', () => {
  for (const folder of Object.keys(FOLDERS)) {
    assert.ok(
      fs.statSync(path.join(__dirname, '..', folder)).isDirectory(),
      folder,
    )
  }
})

test('every .sequelizerc migrations folder is configured', () => {
  const root = path.join(__dirname, '..')
  const folders = fs
    .readdirSync(path.join(root, 'apps'))
    .filter((app) =>
      fs.existsSync(path.join(root, 'apps', app, '.sequelizerc')),
    )
    .map((app) => {
      const rc = fs.readFileSync(
        path.join(root, 'apps', app, '.sequelizerc'),
        'utf8',
      )
      const folder = /'migrations-path': path\.resolve\('([^']+)'\)/.exec(rc)
      return path.posix.join('apps', app, folder?.[1] ?? '<not found>')
    })
  assert.deepEqual(folders.sort(), Object.keys(FOLDERS).sort())
})

test('sees an added file whose name git would quote', () => {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'migration-names-'))
  const git = (...args) =>
    execFileSync(
      'git',
      ['-c', 'user.name=test', '-c', 'user.email=test@example.com', ...args],
      { cwd: repo, stdio: 'pipe' },
    )
  try {
    const file = `${LG}/m-20261222-b\u00e6ta-vi\u00f0.js`
    git('init', '-q')
    git('commit', '-q', '--no-verify', '--allow-empty', '-m', 'base')
    git('update-ref', 'refs/remotes/origin/main', 'HEAD')
    fs.mkdirSync(path.join(repo, LG), { recursive: true })
    fs.writeFileSync(path.join(repo, file), '')
    git('add', '.')
    git('commit', '-q', '--no-verify', '-m', 'add')

    const added = addedSince('main', repo)
    assert.deepEqual(added, [file])
    assert.equal(problems(...added).length, 1)
  } finally {
    fs.rmSync(repo, { recursive: true, force: true })
  }
})

test('accepts the newest name in each folder', () => {
  assert.deepEqual(
    problems(
      `${OJ}/m-d20260408-additional-parties.js`,
      `${LG}/m-20261208-subscriber-restore-expired-end-date.js`,
      `${DOE}/m-20261221-company-message-case-templates.js`,
    ),
    [],
  )
})

test('Official Journal names need the d', () => {
  assert.deepEqual(problems(`${OJ}/m-20260408-additional-parties.js`), [
    [
      `${OJ}/m-20260408-additional-parties.js`,
      'm-20260408-additional-parties.js does not match m-dYYYYMMDD-<description>.js',
    ],
  ])
})

test('Legal Gazette and DoE names must not have it', () => {
  assert.deepEqual(
    problems(`${LG}/m-d20260408-x.js`, `${DOE}/m-d20260408-x.js`),
    [
      [
        `${LG}/m-d20260408-x.js`,
        'm-d20260408-x.js does not match m-YYYYMMDD-<description>.js',
      ],
      [
        `${DOE}/m-d20260408-x.js`,
        'm-d20260408-x.js does not match m-YYYYMMDD-<description>.js',
      ],
    ],
  )
})

test('rejects dates that are not real', () => {
  assert.deepEqual(problems(`${OJ}/m-d20252503-add-fee-transactions.js`), [
    [
      `${OJ}/m-d20252503-add-fee-transactions.js`,
      'm-d20252503-add-fee-transactions.js has 20252503, which is not a real date',
    ],
  ])
  assert.deepEqual(problems(`${LG}/m-20260230-x.js`), [
    [
      `${LG}/m-20260230-x.js`,
      'm-20260230-x.js has 20260230, which is not a real date',
    ],
  ])
  assert.equal(isRealDate('20240229'), true)
  assert.equal(isRealDate('20250229'), false)
  assert.equal(isRealDate('19991231'), false)
})

test('rejects descriptions that are not lowercase kebab-case', () => {
  for (const name of [
    'm-20260101-AddColumn.js',
    'm-20260101-add_column.js',
    'm-20260101-add--column.js',
    'm-20260101-add-column-.js',
    'm-20260101-.js',
    'm-20251203NR2-legacy-subscriber.js',
    'm-20260101-add-column.ts',
    'initial-migration.js',
  ]) {
    assert.equal(problems(`${LG}/${name}`).length, 1, name)
  }
})

test('rejects a file in a subfolder of a migrations folder', () => {
  assert.deepEqual(problems(`${DOE}/old/m-20260101-x.js`), [
    [
      `${DOE}/old/m-20260101-x.js`,
      `is in a subfolder of ${DOE}, where sequelize-cli does not look`,
    ],
  ])
})

test('ignores files outside the migrations folders', () => {
  assert.deepEqual(
    problems(
      'apps/legal-gazette-api/db/seeders/Seed_Anything.js',
      'apps/official-journal-api/src/main.ts',
    ),
    [],
  )
})
