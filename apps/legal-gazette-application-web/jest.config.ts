// The forms' date pickers work in the browser's local time. CI runs in UTC,
// the same clock as Iceland, where a UTC/local mix-up cannot show, so this
// project runs west of UTC (see src/lib/divisionMeetingMinDate.spec.ts). Set
// here, before Jest starts its workers, because the zone cannot be changed
// from inside a test.
process.env.TZ = 'America/Los_Angeles'

export default {
  displayName: 'legal-gazette-application-web',
  preset: '../../jest.preset.js',
  transform: {
    '^(?!.*\\.(js|jsx|ts|tsx|css|json)$)': '@nx/react/plugins/jest',
    '^.+\\.[tj]sx?$': ['babel-jest', { presets: ['@nx/next/babel'] }],
  },
  moduleFileExtensions: ['ts', 'tsx', 'js', 'jsx'],
  coverageDirectory: '../../coverage/apps/legal-gazette-application-web',
}
