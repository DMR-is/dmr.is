// Fails when a pull request adds a Sequelize migration whose file name breaks
// its folder's convention.
//
//   node scripts/check-migration-names.js [base-branch]
//
// The base branch defaults to GITHUB_BASE_REF, which GitHub sets on
// pull_request runs only. Without either (a push to main, a manual run) there
// is nothing to compare against, and the check passes with a note.
//
// sequelize-cli runs pending migrations in file name order and records each
// applied one by its file name in SequelizeMeta. So:
// - The name decides order. A new Official Journal file named m-2026... would
//   sort before every m-d2026... file and run first on a fresh database.
// - Existing files are never checked. Renaming an applied migration makes
//   every database run it a second time, so the old names stay as they are.
//   The check reads only files the pull request ADDS (a rename counts as an
//   add under the new name, so it is checked too).
//
// Folders, from each app's .sequelizerc (migrations-path, resolved against
// the cwd its project.json migrate target runs in):
//   apps/official-journal-api/migrations        m-dYYYYMMDD-<description>.js
//   apps/legal-gazette-api/db/migrations        m-YYYYMMDD-<description>.js
//   apps/directorate-of-equality-api/db/migrations
//                                               m-YYYYMMDD-<description>.js
// YYYYMMDD must be a real calendar date and <description> is lowercase
// kebab-case (a-z, 0-9, single hyphens).

const { execFileSync } = require('child_process')

const FOLDERS = {
  'apps/official-journal-api/migrations': { prefix: 'm-d' },
  'apps/legal-gazette-api/db/migrations': { prefix: 'm-' },
  'apps/directorate-of-equality-api/db/migrations': { prefix: 'm-' },
}

const DESCRIPTION = '[a-z0-9]+(?:-[a-z0-9]+)*'

const isRealDate = (yyyymmdd) => {
  const year = Number(yyyymmdd.slice(0, 4))
  const month = Number(yyyymmdd.slice(4, 6))
  const day = Number(yyyymmdd.slice(6, 8))
  const date = new Date(Date.UTC(year, month - 1, day))
  return (
    year >= 2000 &&
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  )
}

const expectedName = (prefix) => `${prefix}YYYYMMDD-<description>.js`

// Returns undefined for a good name, else the reason it is wrong.
const nameProblem = (fileName, prefix) => {
  const match = new RegExp(
    `^${prefix.replace(/-/g, '\\-')}(\\d{8})-(${DESCRIPTION})\\.js$`,
  ).exec(fileName)
  if (!match) return `does not match ${expectedName(prefix)}`
  if (!isRealDate(match[1])) return `has ${match[1]}, which is not a real date`
  return undefined
}

// addedFiles: paths relative to the repo root, as `git diff --name-only`
// prints them. Returns one problem per bad migration file, in input order.
const findMigrationNameProblems = (addedFiles) => {
  const problems = []
  for (const file of addedFiles) {
    const slash = file.lastIndexOf('/')
    const folder = file.slice(0, slash)
    const fileName = file.slice(slash + 1)
    const config = FOLDERS[folder]
    // A file in a subfolder of a migrations folder is never run.
    const parent = Object.keys(FOLDERS).find((f) => folder.startsWith(`${f}/`))
    if (!config && parent) {
      problems.push({
        file,
        message: `is in a subfolder of ${parent}, where sequelize-cli does not look`,
      })
      continue
    }
    if (!config) continue
    const problem = nameProblem(fileName, config.prefix)
    if (problem) {
      problems.push({
        file,
        message: `${fileName} ${problem}`,
      })
    }
  }
  return problems
}

// -z because git otherwise quotes and escapes a path with a non-ASCII letter,
// which then matches no folder above and is silently skipped.
const addedSince = (base, cwd = process.cwd()) =>
  execFileSync(
    'git',
    [
      'diff',
      '-z',
      '--name-only',
      '--diff-filter=A',
      '--no-renames',
      `origin/${base}...HEAD`,
      '--',
      ...Object.keys(FOLDERS),
    ],
    { cwd, encoding: 'utf8' },
  )
    .split('\0')
    .filter(Boolean)

const main = () => {
  // Accept `main` (as GITHUB_BASE_REF gives it) or `origin/main`.
  const base = (process.argv[2] || process.env.GITHUB_BASE_REF || '').replace(
    /^origin\//,
    '',
  )
  if (!base) {
    console.log(
      'No base branch (not a pull request run and none given), so there are no added migrations to check.',
    )
    return
  }

  const added = addedSince(base)
  const problems = findMigrationNameProblems(added)
  if (problems.length === 0) {
    console.log(
      `Every migration added since origin/${base} is named by its folder's convention (${added.length} added)`,
    )
    return
  }

  console.error(`${problems.length} badly named migration(s):`)
  for (const { file, message } of problems) {
    console.error(`::error file=${file}::${message}.`)
  }
  console.error(
    'Rename the new file before it merges: sequelize-cli runs migrations in file name order and records them by name, so a name cannot change once a database has applied it. Use the date you wrote it and a short lowercase kebab-case description; Official Journal names start m-d.',
  )
  process.exit(1)
}

if (require.main === module) main()

module.exports = {
  FOLDERS,
  addedSince,
  findMigrationNameProblems,
  isRealDate,
}
