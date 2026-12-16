import { defineConfig } from 'vitest/config';

// Tests of firestore.rules against the emulators; `make test-rules` starts them around this run.
export default defineConfig({
  test: {
    include: ['rules-tests/**/*.test.ts'],
    // One emulator database is shared, and the tests clear it between cases.
    fileParallelism: false,
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
