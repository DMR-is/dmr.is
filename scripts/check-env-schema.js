// Fails when source code reads an environment variable that no .env.schema
// declares.
//
//   node scripts/check-env-schema.js
//
// The schemas are the only list of what an app needs from its environment:
// varlock validates the deployed Legal Gazette and Directorate of Equality
// containers against them at boot, and the 1Password setup resolves local
// values from them. A read the schema does not know about gets no local value,
// no boot check and no entry in the task definition review.
//
// Rule:
// - A read in apps/<app>/ must be declared by that app's schema set: its own
//   apps/<app>/.env.schema plus what its @import(...) lines bring in. With
//   pick=[...] only the picked names cross (a trailing * picks a prefix), as in
//   varlock itself; without pick, everything the imported schema declares.
// - A read in libs/ must be declared by at least one app's schema set or the
//   root schema. A library runs inside whichever app imports it, and which apps
//   those are is the Nx graph's business, not this check's.
//
// What counts as a read, after comments are stripped:
//   process.env.NAME     (also process.env?.NAME, here and below)
//   process.env['NAME']  (also "NAME" and `NAME` without ${})
//   process.env[CONST]   when the file has `const CONST = 'NAME'`
//   const { NAME, OTHER = 'x', THIRD: alias } = process.env
// A computed key the file does not bind to a string literal is skipped: it
// cannot be resolved without running the code. The comment stripper does not
// know regular expression literals, so a regex holding a quote or `//` could
// confuse it; none in apps/ or libs/ does today.
//
// Not scanned, because they never run in a deployed process:
// - tests (*.spec.*, *.test.*, *.e2e-spec.*, __tests__/, __mocks__/, jest
//   configs and setup files, test-env.ts). They set the variables they read,
//   with fake values, and CI runs them with an empty environment on purpose.
// - src/gen/, generated OpenAPI clients.

const { execFileSync } = require('child_process')
const fs = require('fs')
const path = require('path')

// Variables no schema should declare, each with the reason. Mostly the OS,
// shell or runtime sets them. Keep this list short; a real setting belongs in a
// schema.
const ALLOWED = {
  CI: 'set by GitHub Actions and most CI runners',
  DOE_ALLOW_DESTRUCTIVE_MIGRATION:
    'one-off operator override typed on the command line for a DoE migration; declaring it would make scripts/varlock-run.sh scrub it from the shell before the migration runs',
  HOME: "the OS user's home directory",
  NODE_ENV:
    'set by Next.js, Jest and every Dockerfile; the root schema declares it for apps that pick it, but code outside those apps reads it as a runtime fact',
  TZ: "the process time zone, read by Node's Date",
}

const SOURCE_FILE = /\.(c|m)?(j|t)sx?$/
const EXCLUDED = [
  /(^|\/)src\/gen\//,
  /(^|\/)node_modules\//,
  /(^|\/)dist\//,
  /\.(spec|test|e2e-spec)\.(c|m)?(j|t)sx?$/,
  /(^|\/)__(tests|mocks)__\//,
  /(^|\/)jest\.(config|setup|preset)[^/]*$/,
  /(^|\/)(test-env|test-setup|setup-tests?)\.(j|t)s$/,
]

const isScanned = (file) =>
  SOURCE_FILE.test(file) && !EXCLUDED.some((pattern) => pattern.test(file))

const NAME = '[A-Za-z_][A-Za-z0-9_]*'

// Replaces comments with spaces, keeping newlines so line numbers hold, and
// leaves string and template literals untouched.
const stripComments = (source) =>
  source.replace(
    /("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`)|\/\*[\s\S]*?\*\/|\/\/[^\n]*/g,
    (match, literal) => literal ?? match.replace(/[^\n]/g, ' '),
  )

const blankStrings = (source) =>
  source.replace(
    /"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`/g,
    (literal) => literal.replace(/[^\n]/g, ' '),
  )

const lineAt = (source, index) => source.slice(0, index).split('\n').length

// Returns [{ name, line }] for every environment read in a file, in order.
const extractEnvReads = (rawSource) => {
  const source = stripComments(rawSource)
  const reads = []

  const constants = new Map()
  for (const m of source.matchAll(
    new RegExp(`\\bconst\\s+(${NAME})\\s*=\\s*(['"\`])(${NAME})\\2`, 'g'),
  )) {
    constants.set(m[1], m[3])
  }

  for (const m of source.matchAll(
    new RegExp(
      `\\bprocess\\.env(?:\\??\\.(${NAME})|(?:\\?\\.)?\\[\\s*(?:(['"\`])(${NAME})\\2|(${NAME}))\\s*\\])`,
      'g',
    ),
  )) {
    const name = m[1] ?? m[3] ?? constants.get(m[4])
    if (name) reads.push({ name, index: m.index })
  }

  // const { A, B = 'x', C: alias, ...rest } = process.env
  // Matched with string contents blanked, so a comma or brace inside a default
  // is not taken for syntax.
  for (const m of blankStrings(source).matchAll(
    /\{([^{}]*)\}\s*=\s*process\.env\b(?!\s*(?:\?\.|[.[]))/g,
  )) {
    let offset = m.index + 1
    for (const part of m[1].split(',')) {
      const key = new RegExp(`^\\s*(${NAME})`).exec(part)
      if (key && !part.trim().startsWith('...')) {
        reads.push({ name: key[1], index: offset + part.indexOf(key[1]) })
      }
      offset += part.length + 1
    }
  }

  return reads
    .sort((a, b) => a.index - b.index)
    .map(({ name, index }) => ({ name, line: lineAt(source, index) }))
}

// Item declarations are `NAME=` at the start of a line; decorators and prose
// are comments. Imports are `@import(<path>[, pick=[A, B_*]])` in a comment.
const parseSchema = (text) => {
  const declared = text
    .split('\n')
    .map((line) => /^([A-Z][A-Z0-9_]*)=/.exec(line)?.[1])
    .filter(Boolean)

  // Join the comment lines so a pick list may span several of them.
  const comments = text
    .split('\n')
    .filter((line) => line.startsWith('#'))
    .map((line) => line.replace(/^#\s?/, ''))
    .join('\n')
  const imports = []
  for (const m of comments.matchAll(/@import\(([^)]*)\)/g)) {
    const [target, ...options] = m[1].split(/,(?![^[]*\])/)
    const pick = options
      .map((o) => /^\s*pick\s*=\s*\[([^\]]*)\]/.exec(o)?.[1])
      .find((p) => p !== undefined)
    imports.push({
      path: target.trim(),
      pick:
        pick === undefined
          ? undefined
          : pick
              .split(',')
              .map((n) => n.trim())
              .filter(Boolean),
    })
  }

  return { declared, imports }
}

// schemas: { [schemaPath]: text }, paths relative to the repo root with
// forward slashes ('.env.schema', 'apps/x/.env.schema'). Returns the set of
// names the schema at schemaPath declares, following its imports.
const resolveDeclared = (schemas, schemaPath, seen = new Set()) => {
  if (seen.has(schemaPath)) return new Set()
  seen.add(schemaPath)
  const text = schemas[schemaPath]
  if (text === undefined) throw new Error(`no schema at ${schemaPath}`)

  const { declared, imports } = parseSchema(text)
  const names = new Set(declared)
  for (const { path: target, pick } of imports) {
    const dir = path.posix.dirname(schemaPath)
    let imported = path.posix.normalize(path.posix.join(dir, target))
    if (!imported.endsWith('.env.schema')) {
      imported = path.posix.join(imported, '.env.schema')
    }
    const available = resolveDeclared(schemas, imported, seen)
    for (const name of available) {
      if (
        pick === undefined ||
        pick.some((p) =>
          p.endsWith('*') ? name.startsWith(p.slice(0, -1)) : p === name,
        )
      ) {
        names.add(name)
      }
    }
  }
  return names
}

const appOf = (file) => /^apps\/([^/]+)\//.exec(file)?.[1]

// files: [{ path, source }], paths relative to the repo root.
// schemas: as for resolveDeclared; must hold '.env.schema' and every
// 'apps/<app>/.env.schema'.
// Returns one problem per undeclared read: { file, line, name, scope }, where
// scope is the app name or 'libs'.
const findUndeclaredEnvReads = ({ files, schemas, allowed = ALLOWED }) => {
  const perApp = new Map()
  const anySchema = new Set(resolveDeclared(schemas, '.env.schema'))
  for (const schemaPath of Object.keys(schemas)) {
    const app = /^apps\/([^/]+)\/\.env\.schema$/.exec(schemaPath)?.[1]
    if (!app) continue
    const names = resolveDeclared(schemas, schemaPath)
    perApp.set(app, names)
    for (const name of names) anySchema.add(name)
  }

  const problems = []
  for (const { path: file, source } of files) {
    if (!isScanned(file)) continue
    const app = appOf(file)
    let declared
    if (app) {
      declared = perApp.get(app)
      if (!declared) {
        problems.push({ file, line: 1, name: undefined, scope: app })
        continue
      }
    } else if (file.startsWith('libs/')) {
      declared = anySchema
    } else {
      continue
    }
    for (const { name, line } of extractEnvReads(source)) {
      if (Object.hasOwn(allowed, name) || declared.has(name)) continue
      problems.push({ file, line, name, scope: app ?? 'libs' })
    }
  }
  return problems
}

const main = () => {
  const rootDir = path.resolve(__dirname, '..')
  const tracked = execFileSync(
    'git',
    ['ls-files', '-z', '--', 'apps', 'libs'],
    {
      cwd: rootDir,
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
    },
  )
    .split('\0')
    .filter(Boolean)

  const schemas = {
    '.env.schema': fs.readFileSync(path.join(rootDir, '.env.schema'), 'utf8'),
  }
  for (const file of tracked) {
    if (/^apps\/[^/]+\/\.env\.schema$/.test(file)) {
      schemas[file] = fs.readFileSync(path.join(rootDir, file), 'utf8')
    }
  }

  const scanned = tracked.filter(isScanned)
  const files = scanned.map((file) => ({
    path: file,
    source: fs.readFileSync(path.join(rootDir, file), 'utf8'),
  }))

  const problems = findUndeclaredEnvReads({ files, schemas })
  if (problems.length === 0) {
    console.log(
      `Every process.env read in apps/ and libs/ is declared in a .env.schema (${scanned.length} files scanned)`,
    )
    return
  }

  console.error(`${problems.length} undeclared environment read(s):`)
  for (const { file, line, name, scope } of problems) {
    if (name === undefined) {
      console.error(
        `::error file=${file}::apps/${scope} has no .env.schema, so none of its environment reads are declared.`,
      )
    } else if (scope === 'libs') {
      console.error(
        `::error file=${file},line=${line}::process.env.${name} is not declared in any .env.schema.`,
      )
    } else {
      console.error(
        `::error file=${file},line=${line}::process.env.${name} is not declared in apps/${scope}/.env.schema or picked by its @import.`,
      )
    }
  }
  console.error(
    "Declare each variable in the app's .env.schema (or add it to the app's @import pick list if the root schema already declares it). Do not mark it @required=true unless every deployed task definition sets it: the Legal Gazette and Directorate of Equality containers validate the schema at boot. A variable the OS or runtime sets belongs in ALLOWED in scripts/check-env-schema.js, with the reason.",
  )
  process.exit(1)
}

if (require.main === module) main()

module.exports = {
  ALLOWED,
  extractEnvReads,
  findUndeclaredEnvReads,
  isScanned,
  parseSchema,
  resolveDeclared,
  stripComments,
}
