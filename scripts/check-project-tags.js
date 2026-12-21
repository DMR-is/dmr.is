// Fails when a workspace project lacks the tags and description that the
// module boundary rule and readers of the graph rely on.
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

const main = (graphFile) => {
  if (!graphFile) {
    console.error(
      'usage: node scripts/check-project-tags.js <nx graph --file output>',
    )
    process.exit(2)
  }

  const { graph } = JSON.parse(fs.readFileSync(graphFile, 'utf8'))

  const problems = findTagProblems(graph)
  if (problems.length === 0) {
    console.log('Every project has valid scope, runtime and type tags')
    return
  }

  console.error(`${problems.length} project tag problem(s):`)
  for (const { project, root, message } of problems) {
    console.error(
      `::error file=${root}/project.json::${project} ${message}. Set it in ${root}/project.json.`,
    )
  }
  process.exit(1)
}

if (require.main === module) main(process.argv[2])

module.exports = { findTagProblems, VOCABULARY }
