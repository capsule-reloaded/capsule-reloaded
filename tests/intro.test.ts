// The start of the game against the original: every frame of the intro, then the first menu.

import { expect, it } from 'vitest';
import { compareWithRecording } from '../tools/lib/compare.ts';

it('plays the intro and the first menu frames exactly as the original', () => {
  const r = compareWithRecording('intro');
  expect(r.compared).toBe(303);
  expect(r.different).toEqual([]);
  expect(r.randOutOfStep).toBe(-1);
});
