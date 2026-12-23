/* eslint-env node */
/** Jest `globalTeardown`: removes the container `setup.js` started. */
const { execFileSync } = require('node:child_process')

module.exports = async () => {
  execFileSync('docker', [
    'stop',
    '--time',
    '1',
    globalThis.__INTEGRATION_DB_CONTAINER__,
  ])
}
