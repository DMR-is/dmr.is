// Fails when a workspace project imports another workspace package that its
// own package.json does not declare.
//
//   NX_DAEMON=false yarn nx graph --file=/tmp/graph.json
//   node scripts/check-workspace-dependencies.js /tmp/graph.json
//
// Yarn links every workspace package into the root node_modules, so an
// undeclared `@dmr.is/*` import still resolves locally and in CI. It breaks
// where an install is scoped to one project's declared dependencies (a focused
// `yarn workspaces focus` install), and it hides from anyone reading the
// manifest what a package really depends on.
//
// The edges come from Nx's project graph, which reads the actual imports.
// Static and dynamic imports count. Implicit dependencies are skipped: they
// are configured in project.json for build ordering, not imported.

const fs = require('fs')
const path = require('path')

const DEPENDENCY_FIELDS = [
  'dependencies',
  'devDependencies',
  'peerDependencies',
  'optionalDependencies',
]

const declares = (manifest, packageName) =>
  DEPENDENCY_FIELDS.some((field) =>
    Object.prototype.hasOwnProperty.call(manifest[field] ?? {}, packageName),
  )

// graph: the `graph` object of `nx graph --file` output.
// readManifest(root): the parsed package.json of the project at `root`.
// Returns one entry per undeclared edge, sorted by source then target.
const findUndeclaredDependencies = (graph, readManifest) => {
  const manifests = new Map()
  const manifestOf = (project) => {
    if (!manifests.has(project)) {
      manifests.set(project, readManifest(graph.nodes[project].data.root))
    }
    return manifests.get(project)
  }

  const undeclared = []
  for (const [source, edges] of Object.entries(graph.dependencies)) {
    if (!graph.nodes[source]) continue

    for (const edge of edges) {
      // npm packages appear as `npm:<name>` targets, not workspace nodes.
      if (!graph.nodes[edge.target] || edge.type === 'implicit') continue

      const packageName = manifestOf(edge.target).name
      if (!packageName) {
        throw new Error(
          `${graph.nodes[edge.target].data.root}/package.json has no name, so ${source}'s import of ${edge.target} cannot be checked`,
        )
      }
      if (!declares(manifestOf(source), packageName)) {
        undeclared.push({
          source,
          sourceRoot: graph.nodes[source].data.root,
          target: edge.target,
          packageName,
          type: edge.type,
        })
      }
    }
  }

  return undeclared.sort(
    (a, b) =>
      a.source.localeCompare(b.source) || a.target.localeCompare(b.target),
  )
}

const main = (graphFile) => {
  if (!graphFile) {
    console.error(
      'usage: node scripts/check-workspace-dependencies.js <nx graph --file output>',
    )
    process.exit(2)
  }

  const { graph } = JSON.parse(fs.readFileSync(graphFile, 'utf8'))
  const readManifest = (root) =>
    JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))

  const undeclared = findUndeclaredDependencies(graph, readManifest)
  if (undeclared.length === 0) {
    console.log('Every workspace import is declared in its package.json')
    return
  }

  console.error(
    `${undeclared.length} workspace import(s) missing from package.json:`,
  )
  for (const { sourceRoot, packageName, type } of undeclared) {
    console.error(
      `::error file=${sourceRoot}/package.json::${sourceRoot} imports ${packageName} (${type}) but does not declare it. Add "${packageName}": "*" to its dependencies (or devDependencies if only tests use it), then run yarn.`,
    )
  }
  process.exit(1)
}

if (require.main === module) main(process.argv[2])

module.exports = { findUndeclaredDependencies }
