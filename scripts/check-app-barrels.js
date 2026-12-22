// Fails when an app gains a barrel file: an index file under apps/<app>/src/
// that only re-exports other modules.
//
//   node scripts/check-app-barrels.js
//
// Inside an app, import the module that defines a thing, not a folder's
// index. A barrel hides where a symbol lives, pulls every sibling module into
// whatever imports one of them (and into each test that does), and is where
// import cycles start. Libraries keep their entry points; this is about apps.
//
// Checked: apps/*/src/**/index.{ts,tsx,js,jsx}, minus src/gen/ (generated
// OpenAPI clients ship their own index files). No app has an entry file named
// index under src/ (NestJS apps start at main.ts, Next.js apps at app/), so
// none is exempt.
//
// A barrel is a file that, once comments are removed, holds nothing but
// re-exports (export * from, export * as x from, export { a } from, export
// type { a } from) plus, optionally, imports and bare export lists
// (import { a } from './a' with export { a }), and at least one export. A
// leading 'use client' or 'use server' does not change that.
// Anything else, such as a const built from its imports, makes it a module
// with a job, not a barrel. This is a pattern match over whole statements,
// not a TypeScript parse; a file it cannot fully account for is not a barrel,
// so it errs towards silence.

const { execFileSync } = require('child_process')
const fs = require('fs')
const path = require('path')

// Barrels that predate this check. This list may only shrink: delete a file
// here when you remove the barrel (point its importers at the modules
// themselves), and never add one.
const BASELINE = [
  'apps/official-journal-api/src/util/index.ts',
  'apps/regulations-api/src/models/index.ts',
]

const INDEX_FILE = /^apps\/[^/]+\/src\/(?:.+\/)?index\.(?:ts|tsx|js|jsx)$/
const isChecked = (file) => INDEX_FILE.test(file) && !/\/src\/gen\//.test(file)

const stripComments = (source) =>
  source.replace(
    /("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`)|\/\*[\s\S]*?\*\/|\/\/[^\n]*/g,
    (match, literal) => literal ?? ' ',
  )

const SPECIFIER = `(['"])[^'"\\n]+\\1`
const RE_EXPORT = new RegExp(
  `\\bexport\\s+(?:type\\s+)?(?:\\*(?:\\s+as\\s+[\\w$]+)?|\\{[^}]*\\})\\s*from\\s*${SPECIFIER}\\s*;?`,
  'g',
)
const EXPORT_LIST = /\bexport\s+(?:type\s+)?\{[^}]*\}\s*;?/g
const IMPORT = new RegExp(
  `\\bimport\\s+(?:(?:type\\s+)?[^'";]*?\\s*from\\s*)?${SPECIFIER}\\s*;?`,
  'g',
)

const DIRECTIVES = /^(?:\s*(['"])use (?:client|server)\1\s*;?)+/

const isBarrel = (source) => {
  let rest = stripComments(source).replace(DIRECTIVES, ' ')
  let exports = 0
  rest = rest.replace(RE_EXPORT, () => {
    exports += 1
    return ' '
  })
  rest = rest.replace(IMPORT, ' ')
  rest = rest.replace(EXPORT_LIST, () => {
    exports += 1
    return ' '
  })
  return exports > 0 && rest.trim() === ''
}

// files: [{ path, source }], paths relative to the repo root; files outside
// the checked pattern are ignored. Returns { added, stale }: barrels missing
// from the baseline, and baseline entries that are gone or no longer barrels.
const findAppBarrels = (files, baseline = BASELINE) => {
  const barrels = files
    .filter(({ path: file }) => isChecked(file))
    .filter(({ source }) => isBarrel(source))
    .map(({ path: file }) => file)
    .sort()
  return {
    added: barrels.filter((file) => !baseline.includes(file)),
    stale: baseline.filter((file) => !barrels.includes(file)),
  }
}

const main = () => {
  const rootDir = path.resolve(__dirname, '..')
  const files = execFileSync('git', ['ls-files', '-z', '--', 'apps'], {
    cwd: rootDir,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  })
    .split('\0')
    .filter(isChecked)
    .map((file) => ({
      path: file,
      source: fs.readFileSync(path.join(rootDir, file), 'utf8'),
    }))

  const { added, stale } = findAppBarrels(files)
  if (added.length === 0 && stale.length === 0) {
    console.log(
      `No new barrel files in apps/ (${files.length} index files checked, ${BASELINE.length} older barrels on the baseline)`,
    )
    return
  }

  for (const file of added) {
    console.error(
      `::error file=${file}::${file} only re-exports other modules. Apps do not use barrel files.`,
    )
  }
  if (added.length > 0) {
    console.error(
      'Import each symbol from the module that defines it and delete the index file. If the file should build or export something of its own, it is not a barrel and will pass once it does.',
    )
  }
  for (const file of stale) {
    console.error(
      `::error file=scripts/check-app-barrels.js::${file} is on the BASELINE list but is no longer a barrel. Remove it from the list.`,
    )
  }
  process.exit(1)
}

if (require.main === module) main()

module.exports = {
  BASELINE,
  findAppBarrels,
  isBarrel,
  isChecked,
}
