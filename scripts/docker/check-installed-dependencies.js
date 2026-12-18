// Fails an image build whose node_modules lacks a package the app needs at
// runtime:
//
//   node check-installed-dependencies.js <package.json> <node_modules>
//
// <package.json> is the one Nx generates into the app's dist/. Nx derives its
// dependencies from what the bundle imports, while a Yarn workspace install
// gives only what the workspace manifests declare. A package the code imports
// but no manifest declares would otherwise surface as MODULE_NOT_FOUND at
// container start, after the deploy.

const fs = require('fs')
const path = require('path')

// Never loaded at runtime: type declarations, and the @dmr.is/* workspace libs
// (`"*"`) webpack already bundled into main.js.
const isBuildOnly = (name, spec) =>
  name.startsWith('@types/') || (name.startsWith('@dmr.is/') && spec === '*')

// `ignore` names packages the image provides another way, such as a global
// install in the runner stage.
const missingDependencies = (packageJson, nodeModulesDir, ignore = []) =>
  Object.entries(packageJson.dependencies ?? {})
    .filter(([name, spec]) => !isBuildOnly(name, spec))
    .map(([name]) => name)
    .filter((name) => !ignore.includes(name))
    .filter(
      (name) => !fs.existsSync(path.join(nodeModulesDir, name, 'package.json')),
    )

module.exports = { missingDependencies }

if (require.main === module) {
  const [packageJsonPath, nodeModulesDir, ...ignore] = process.argv.slice(2)
  if (!packageJsonPath || !nodeModulesDir) {
    throw new Error(
      'Usage: node check-installed-dependencies.js <package.json> <node_modules> [ignored-package...]',
    )
  }

  const packageJson = JSON.parse(fs.readFileSync(packageJsonPath, 'utf8'))
  const missing = missingDependencies(packageJson, nodeModulesDir, ignore)
  if (missing.length > 0) {
    console.error(
      `The app imports packages its workspace manifests do not declare, so ` +
        `the install left them out:\n  ${missing.join('\n  ')}\n` +
        'Declare each in the package.json of the app or lib that imports it.',
    )
    process.exit(1)
  }
}
