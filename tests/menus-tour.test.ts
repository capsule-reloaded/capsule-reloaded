// Every screen of the menu tree in each of the seven languages against the original (the menu-tour-*
// recordings): the layouts depend on the widths of the texts. See menus.test.ts.

import { expect, it } from 'vitest';
import { compareWithRecording } from '../tools/lib/compare.ts';

/** language code -> number of frames of its recording */
const TOURS: Record<string, number> = { en: 1657, fi: 1668, sv: 1679, de: 1690, fr: 1701, es: 1712, it: 1723 };

for (const [code, frames] of Object.entries(TOURS)) {
  it(`menu-tour-${code}: every frame as in the original`, () => {
    const r = compareWithRecording(`menu-tour-${code}`, false);
    expect(r.compared).toBe(frames);
    expect(r.different).toEqual([]);
    expect(r.randOutOfStep).toBe(-1);
  });
}
