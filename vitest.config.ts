import { defineConfig } from 'vitest/config';
import { versioning } from './tools/build/versioning.ts';

// Unit tests and replays of the reference recordings (tests/e2e holds the browser tests, run with `npm run e2e`).
export default defineConfig({
  plugins: [versioning()],
  test: {
    include: ['tests/*.test.ts'],
    // the replays play thousands of frames: generous limits for slow or busy machines
    testTimeout: 180_000,
  },
});
