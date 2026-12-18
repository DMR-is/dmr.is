/* eslint-disable */
export default {
  displayName: 'legal-gazette-api',
  preset: '../../jest.preset.js',
  testEnvironment: 'node',
  transform: {
    '^.+\\.[tj]s$': ['@swc/jest'],
  },
  // Needs Docker: see jest.integration.config.ts.
  testPathIgnorePatterns: ['/node_modules/', '\\.integration\\.spec\\.ts$'],
  moduleFileExtensions: ['ts', 'js', 'html'],
  setupFiles: ['<rootDir>/src/test-env.ts'],
  coverageDirectory: '../../coverage/apps/legal-gazette-api',
}
