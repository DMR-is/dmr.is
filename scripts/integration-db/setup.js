/* eslint-env node */
/**
 * Jest `globalSetup` for the `test-integration` targets: one disposable
 * PostgreSQL 16 container per run, migrated with the app's own migrations, and
 * the `DB_*` variables every `AppModule` reads pointed at it.
 *
 * The variables are always overwritten. These suites truncate tables, so they
 * must never reach a database the surrounding shell happens to name.
 */
const { execFileSync } = require('node:child_process')
const { randomBytes } = require('node:crypto')
const { existsSync } = require('node:fs')
const { join } = require('node:path')
const { setTimeout: sleep } = require('node:timers/promises')

const { Client } = require('pg')

const READY_TIMEOUT_MS = 60_000

const docker = (args, options) =>
  execFileSync('docker', args, { encoding: 'utf8', ...options }).trim()

/** The image serves TCP only once its init scripts are done. */
const waitUntilReady = async (config) => {
  const deadline = Date.now() + READY_TIMEOUT_MS

  for (;;) {
    const client = new Client(config)

    try {
      await client.connect()
      return
    } catch (error) {
      if (Date.now() > deadline) {
        throw error
      }

      await sleep(200)
    } finally {
      await client.end().catch(() => undefined)
    }
  }
}

module.exports = async (_globalConfig, { rootDir }) => {
  const password = randomBytes(16).toString('hex')

  const container = docker(
    [
      'run',
      '--rm',
      '--detach',
      '--env',
      'POSTGRES_PASSWORD',
      '--publish',
      '127.0.0.1::5432',
      'postgres:16',
    ],
    { env: { ...process.env, POSTGRES_PASSWORD: password } },
  )
  globalThis.__INTEGRATION_DB_CONTAINER__ = container

  try {
    const port = docker(['port', container, '5432/tcp'])
      .split('\n')[0]
      .split(':')
      .pop()

    await waitUntilReady({
      host: '127.0.0.1',
      port: Number(port),
      user: 'postgres',
      password,
      database: 'postgres',
    })

    Object.assign(process.env, {
      DB_HOST: '127.0.0.1',
      DB_PORT: port,
      DB_USER: 'postgres',
      DB_PASS: password,
      DB_NAME: 'postgres',
    })

    if (existsSync(join(rootDir, '.sequelizerc'))) {
      execFileSync(
        join(__dirname, '../../node_modules/.bin/sequelize-cli'),
        ['db:migrate'],
        {
          cwd: rootDir,
          env: { ...process.env, NODE_ENV: 'development' },
          stdio: ['ignore', 'ignore', 'inherit'],
        },
      )
    }
  } catch (error) {
    docker(['stop', '--time', '1', container])
    throw error
  }
}
