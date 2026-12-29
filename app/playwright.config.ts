import { defineConfig, devices } from '@playwright/test';

const DEV_SERVER_URL = 'http://127.0.0.1:5173';

// `make e2e` starts the Firebase emulators around this run; Playwright starts and stops the dev
// server, which is the build that talks to them (src/firebase.ts).
export default defineConfig({
  testDir: 'e2e',
  outputDir: 'e2e-results',
  // The app spends about half a second of CPU on each of up to 60 letters, more on a busy machine.
  // A step that hangs fails sooner, by the limits below.
  timeout: 300_000,
  expect: { timeout: 15_000 },
  forbidOnly: !!process.env.CI,
  use: {
    ...devices['Desktop Chrome'],
    baseURL: DEV_SERVER_URL,
    actionTimeout: 15_000,
    trace: 'retain-on-failure',
    launchOptions: {
      // The browser can reach this machine and nothing else, so no fault in the app's emulator
      // wiring can write to production.
      args: ['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost'],
    },
  },
  webServer: {
    command: 'npm run dev -- --host 127.0.0.1 --port 5173 --strictPort',
    url: DEV_SERVER_URL,
    // A server already on the port may be another checkout's.
    reuseExistingServer: false,
  },
});
