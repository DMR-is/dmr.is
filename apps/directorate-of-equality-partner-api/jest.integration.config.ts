/* eslint-disable */
/** Suites that need a real PostgreSQL 16. Requires Docker. */
export default {
  displayName: 'directorate-of-equality-partner-api-integration',
  preset: '../../jest.preset.js',
  testEnvironment: 'node',
  testMatch: ['<rootDir>/src/**/*.integration.spec.ts'],
  globalSetup: '../../scripts/integration-db/setup.js',
  globalTeardown: '../../scripts/integration-db/teardown.js',
  transform: {
    '^.+\\.[tj]s$': ['@swc/jest'],
  },
  moduleFileExtensions: ['ts', 'js', 'html'],
}
