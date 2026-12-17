/* eslint-disable */
/** Suites that need a real PostgreSQL 16. Requires Docker. */
export default {
  displayName: 'legal-gazette-api-integration',
  preset: '../../jest.preset.js',
  testEnvironment: 'node',
  testMatch: ['<rootDir>/src/**/*.integration.spec.ts'],
  setupFiles: ['<rootDir>/src/test-env.ts'],
  globalSetup: '../../scripts/integration-db/setup.js',
  globalTeardown: '../../scripts/integration-db/teardown.js',
  transform: {
    '^.+\\.[tj]s$': ['@swc/jest'],
  },
  moduleFileExtensions: ['ts', 'js', 'html'],
}
