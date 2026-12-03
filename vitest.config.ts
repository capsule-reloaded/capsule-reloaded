import { defineConfig } from 'vitest/config';
import { versioning } from './tools/build/versioning.ts';

// Unit tests and replays of the reference recordings (tests/e2e holds the browser tests, run with `npm run e2e`).
export default defineConfig({
  plugins: [versioning()],
  test: {
    include: ['tests/*.test.ts'],
    // the replays play thousands of frames and fingerprint each one (an MD5 of 1.9 MB a frame, most of their time):
    // 20 to 70 seconds on a quiet laptop, three to ten times that with four workers on a machine busy with other
    // work (a browser rendering WebGL in software). A limit is not a check of the game: generous, for busy machines.
    testTimeout: 900_000,
  },
});
