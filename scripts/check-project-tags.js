// Fails when a workspace project lacks the tags and description that the
// module boundary rule and readers of the graph rely on, or when its Nx name
// does not follow its package name.
//
//   NX_DAEMON=false yarn nx graph --file=/tmp/graph.json
//   node scripts/check-project-tags.js /tmp/graph.json
//
// `@nx/enforce-module-boundaries` in .eslintrc.yml constrains imports by the
// `scope:` and `runtime:` tags. A project with a scope: tag but no runtime:
// tag (or the reverse) matches only half the constraints, so a missing or
// misspelt tag silently switches half the rule off. Every project needs exactly
// one tag per prefix,
// from the vocabulary below, and a non-empty `metadata.description`. Tags with
// other prefixes (Nx adds `npm:private` itself) are ignored.
//
// A project's Nx name is its package name without the `@dmr.is/` scope. The
// package name is what code imports, so a library's Nx name follows it. Apps
// are not imported and their Nx name is the deploy identifier, so an app keeps
// its Nx name and its package name follows. NAME_BASELINE lists the projects
// that broke this rule when the check was added; it may only shrink.

const fs = require('fs')

const VOCABULARY = {
  scope: ['lg', 'ojoi', 'doe', 'regulations', 'shared'],
  runtime: ['browser', 'server', 'universal', 'mixed', 'tooling'],
  type: [
    'app',
    'domain',
    'ui',
    'integration',
    'platform',
    'util',
    'testing',
    'tooling',
  ],
}

const PACKAGE_SCOPE = '@dmr.is/'

// Nx name -> package name, for each project whose Nx name did not follow its
// package name when this check was added. Remove an entry when its project is
// renamed; never add one.
const NAME_BASELINE = {
  '@dmr.is/apm': '@dmr.is/apm',
  'client-utils': '@dmr.is/utils-client',
  'directorate-of-equality-api': '@dmr.is/doe-api',
  'directorate-of-equality-partner-api': 'directorate-of-equality-partner-api',
  'directorate-of-equality-web': '@dmr.is/doe-web',
  'dmr-logging': '@dmr.is/logging',
  'dmr-shared-utils': '@dmr.is/utils-shared',
  dto: '@dmr.is/shared-dto',
  'journal-mock': '@dmr.is/mocks',
  schemas: '@dmr.is/legal-gazette-schemas',
  'server-utils': '@dmr.is/utils-server',
  'shared-decorators': '@dmr.is/decorators',
  'shared-dmr-ui': '@dmr.is/ui',
  'shared-dmr-ui-lazy': '@dmr.is/ui-lazy',
  'shared-island-auth-nest': '@dmr.is/island-auth-nest',
  'shared-island-regulations': '@dmr.is/island-regulations',
  'shared-island-ui-theme': '@dmr.is/island-ui-theme',
  'shared-pipelines': '@dmr.is/pipelines',
  'shared-sequelize': '@dmr.is/db',
  'shared-types-types': '@dmr.is/types',
}

// graph: the `graph` object of `nx graph --file` output.
// Returns one entry per problem, sorted by project.
const findTagProblems = (graph) => {
  const problems = []
  for (const [project, { data }] of Object.entries(graph.nodes)) {
    const report = (message) =>
      problems.push({ project, root: data.root, message })
    const tags = data.tags ?? []

    for (const [prefix, allowed] of Object.entries(VOCABULARY)) {
      const values = tags
        .filter((tag) => tag.startsWith(`${prefix}:`))
        .map((tag) => tag.slice(prefix.length + 1))

      if (values.length !== 1) {
        report(
          `has ${values.length} ${prefix}: tags${values.length ? ` (${values.join(', ')})` : ''}, needs exactly one of ${allowed.join(', ')}`,
        )
      } else if (!allowed.includes(values[0])) {
        report(
          `has unknown tag ${prefix}:${values[0]}, needs one of ${allowed.join(', ')}`,
        )
      }
    }

    const description = data.metadata?.description
    if (typeof description !== 'string' || description.trim() === '') {
      report('has no metadata.description')
    }
  }

  return problems.sort((a, b) => a.project.localeCompare(b.project))
}

// graph: the `graph` object of `nx graph --file` output, whose nodes carry
// each project's package.json name as `metadata.js.packageName`.
// baseline: Nx name -> package name of tolerated mismatches.
// Returns one entry per problem, sorted by project.
const findNameProblems = (graph, baseline = NAME_BASELINE) => {
  const problems = []
  for (const [project, { data }] of Object.entries(graph.nodes)) {
    const report = (message) =>
      problems.push({ project, root: data.root, message })
    const packageName = data.metadata?.js?.packageName
    const baselined = Object.prototype.hasOwnProperty.call(baseline, project)

    if (typeof packageName !== 'string' || packageName === '') {
      report(
        `has no package name; give ${data.root}/package.json a "name" of ${PACKAGE_SCOPE}${project}`,
      )
      continue
    }

    const scoped = packageName.startsWith(PACKAGE_SCOPE)
    const matches =
      scoped && packageName.slice(PACKAGE_SCOPE.length) === project
    // An app keeps its Nx name (the deploy identifier); a library's Nx name
    // follows its package name. A package outside the scope is renamed either
    // way.
    const fix =
      data.projectType === 'application' || !scoped
        ? `name the package ${PACKAGE_SCOPE}${project}`
        : `name the project ${packageName.slice(PACKAGE_SCOPE.length)}`

    if (baselined) {
      if (matches) {
        report(
          `now matches its package name ${packageName}; remove it from NAME_BASELINE in scripts/check-project-tags.js`,
        )
      } else if (baseline[project] !== packageName) {
        report(
          `has package name ${packageName}, but NAME_BASELINE lists ${baseline[project]}; ${fix} and remove it from NAME_BASELINE in scripts/check-project-tags.js`,
        )
      }
    } else if (!scoped) {
      report(
        `has package name ${packageName}, outside the ${PACKAGE_SCOPE} scope; ${fix}`,
      )
    } else if (!matches) {
      report(`does not follow its package name ${packageName}; ${fix}`)
    }
  }

  for (const project of Object.keys(baseline)) {
    if (!graph.nodes[project]) {
      problems.push({
        project,
        root: undefined,
        message: `is not a workspace project; remove it from NAME_BASELINE in scripts/check-project-tags.js`,
      })
    }
  }

  return problems.sort((a, b) => a.project.localeCompare(b.project))
}

const main = (graphFile) => {
  if (!graphFile) {
    console.error(
      'usage: node scripts/check-project-tags.js <nx graph --file output>',
    )
    process.exit(2)
  }

  const { graph } = JSON.parse(fs.readFileSync(graphFile, 'utf8'))

  const tagProblems = findTagProblems(graph)
  const nameProblems = findNameProblems(graph)
  if (tagProblems.length === 0 && nameProblems.length === 0) {
    console.log(
      'Every project has valid scope, runtime and type tags and a name that follows its package name',
    )
    return
  }

  if (tagProblems.length > 0) {
    console.error(`${tagProblems.length} project tag problem(s):`)
    for (const { project, root, message } of tagProblems) {
      console.error(
        `::error file=${root}/project.json::${project} ${message}. Set it in ${root}/project.json.`,
      )
    }
  }
  if (nameProblems.length > 0) {
    console.error(`${nameProblems.length} project name problem(s):`)
    for (const { project, root, message } of nameProblems) {
      const file = root
        ? `${root}/project.json`
        : 'scripts/check-project-tags.js'
      console.error(`::error file=${file}::${project} ${message}.`)
    }
  }
  process.exit(1)
}

if (require.main === module) main(process.argv[2])

module.exports = {
  findNameProblems,
  findTagProblems,
  NAME_BASELINE,
  VOCABULARY,
}
