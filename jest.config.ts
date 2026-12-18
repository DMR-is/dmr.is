import { getJestProjectsAsync } from '@nx/jest'

// The integration suites run one at a time through their own Nx target. In a
// combined run Jest starts a shared `globalSetup` once, so they would all use
// the first one's database.
const isIntegration = (config: string) =>
  config.endsWith('jest.integration.config.ts')

export default async () => ({
  projects: (await getJestProjectsAsync()).filter(
    (project) => !isIntegration(project),
  ),
})
