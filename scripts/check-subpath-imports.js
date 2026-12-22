// Fails when a workspace package's package.json "imports" (Node subpath
// imports, `#src/...`) could reach outside the package's own ./src/.
//
//   node scripts/check-subpath-imports.js
//
// `@nx/enforce-module-boundaries` in .eslintrc.yml skips every `#` import
// (`allow: ['^#']`), because it only accepts relative paths for same-project
// imports. That is safe only while each "imports" target is a file in the
// importing package. A target may also be a bare specifier naming another
// package (`"#src/x": "@dmr.is/utils-shared"`) or climb out with `..`; such an
// import would skip the tag, cycle and buildable-lib checks. So every target,
// including those nested in condition objects and arrays, must start with
// `./src/` and contain no `..` segment.
//
// Keys are `#src/...` in apps and `#lib/...` in libraries, never `#/...`
// (TypeScript 5.8 and jest-resolve reject it). App or library is decided by the
// workspace location: under apps/ is an app, under libs/ a library. Every
// workspace lives under one of the two, and the location needs no Nx graph.

const fs = require('fs')
const path = require('path')

const KEY_PREFIX = { app: '#src/', library: '#lib/' }
const TARGET_PREFIX = './src/'

// location: workspace path relative to the repo root, e.g. 'apps/x'.
const kindOf = (location) => {
  const top = location.split('/')[0]
  if (top === 'apps') return 'app'
  if (top === 'libs') return 'library'
  return undefined
}

// Yields [where, target] for every leaf of an "imports" value. `where` names
// the condition path, e.g. ' (condition "node")'.
function* leaves(value, conditions = []) {
  const where = conditions.length
    ? ` (condition ${conditions.map((c) => `"${c}"`).join(' > ')})`
    : ''
  if (Array.isArray(value)) {
    for (const [index, item] of value.entries()) {
      yield* leaves(item, [...conditions, `[${index}]`])
    }
  } else if (value !== null && typeof value === 'object') {
    for (const [condition, item] of Object.entries(value)) {
      yield* leaves(item, [...conditions, condition])
    }
  } else {
    yield [where, value]
  }
}

const targetProblem = (target) => {
  // null excludes a subpath and points nowhere.
  if (target === null) return undefined
  if (typeof target !== 'string') {
    return 'is not a path string'
  }
  if (!target.startsWith(TARGET_PREFIX)) {
    return `does not start with ${TARGET_PREFIX}`
  }
  if (target.split(/[/\\]/).includes('..')) {
    return 'has a .. segment'
  }
  return undefined
}

// packages: [{ name, location, imports }], location relative to the repo root
// and imports the parsed "imports" field (absent when the package has none).
// Returns one entry per problem, sorted by location then key.
const findSubpathImportProblems = (packages) => {
  const problems = []
  for (const { name, location, imports } of packages) {
    if (imports === undefined) continue
    const report = (key, message) =>
      problems.push({ name, location, key, message })

    if (
      imports === null ||
      typeof imports !== 'object' ||
      Array.isArray(imports)
    ) {
      report(undefined, '"imports" is not an object')
      continue
    }

    const kind = kindOf(location)
    const prefix = KEY_PREFIX[kind]
    for (const [key, value] of Object.entries(imports)) {
      if (!kind) {
        report(
          key,
          'is in a package outside apps/ and libs/, so its key prefix is unknown',
        )
      } else if (key.startsWith('#/')) {
        report(key, `uses #/, which TypeScript and Jest reject; use ${prefix}`)
      } else if (!key.startsWith(prefix)) {
        report(key, `does not start with ${prefix} (${kind})`)
      }

      for (const [where, target] of leaves(value)) {
        const problem = targetProblem(target)
        if (problem) {
          report(key, `target ${JSON.stringify(target)}${where} ${problem}`)
        }
      }
    }
  }

  return problems.sort(
    (a, b) =>
      a.location.localeCompare(b.location) ||
      (a.key ?? '').localeCompare(b.key ?? ''),
  )
}

// Expands the root package.json "workspaces" (exact paths and trailing `/*`
// globs) to the locations that hold a package.json.
const workspaceLocations = (rootDir) => {
  const rootManifest = JSON.parse(
    fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'),
  )
  const patterns = Array.isArray(rootManifest.workspaces)
    ? rootManifest.workspaces
    : (rootManifest.workspaces?.packages ?? [])

  const locations = []
  for (const pattern of patterns) {
    if (pattern.endsWith('/*') && !pattern.slice(0, -2).includes('*')) {
      const parent = pattern.slice(0, -2)
      for (const entry of fs.readdirSync(path.join(rootDir, parent), {
        withFileTypes: true,
      })) {
        if (entry.isDirectory()) locations.push(`${parent}/${entry.name}`)
      }
    } else if (pattern.includes('*')) {
      throw new Error(
        `unsupported workspaces pattern ${pattern}; extend workspaceLocations in scripts/check-subpath-imports.js`,
      )
    } else {
      locations.push(pattern)
    }
  }

  return locations.filter((location) =>
    fs.existsSync(path.join(rootDir, location, 'package.json')),
  )
}

const main = () => {
  const rootDir = path.resolve(__dirname, '..')
  const packages = workspaceLocations(rootDir).map((location) => {
    const manifest = JSON.parse(
      fs.readFileSync(path.join(rootDir, location, 'package.json'), 'utf8'),
    )
    return { name: manifest.name, location, imports: manifest.imports }
  })

  const problems = findSubpathImportProblems(packages)
  const checked = packages.filter((p) => p.imports !== undefined).length
  if (problems.length === 0) {
    console.log(
      `Every package.json "imports" target stays inside its package's ./src/ (${checked} of ${packages.length} workspaces have "imports")`,
    )
    return
  }

  console.error(`${problems.length} package.json "imports" problem(s):`)
  for (const { name, location, key, message } of problems) {
    const subject = key === undefined ? '' : ` key "${key}"`
    console.error(
      `::error file=${location}/package.json::${name}${subject} ${message}.`,
    )
  }
  console.error(
    `Point every "imports" target at a file under the package's own ${TARGET_PREFIX} (apps use ${KEY_PREFIX.app}..., libraries ${KEY_PREFIX.library}...). Import another workspace package by its package name instead, so the module boundary rule sees it.`,
  )
  process.exit(1)
}

if (require.main === module) main()

module.exports = {
  findSubpathImportProblems,
  kindOf,
  workspaceLocations,
}
