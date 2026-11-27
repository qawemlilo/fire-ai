import { defineConfig } from '@playwright/test'

// Performance tests drive the real app in Electron. Run them with `npm run test:perf`,
// which builds the app into out-test/ first.
export default defineConfig({
  testDir: 'tests',
  // One window at a time: two apps drawing at once would spoil each other's frame times.
  workers: 1,
  fullyParallel: false,
  timeout: 90_000,
  // A slow frame can be the machine rather than the app, so a failure gets one more go.
  retries: 1,
  reporter: [['list']]
})
