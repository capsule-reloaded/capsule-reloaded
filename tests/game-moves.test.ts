// The falling capsule against the original (see game-replay.ts): tapes of slides, turns and drops, random key
// mashing at levels 1, 9, 12 and 20, every speed level, and the countdown that runs out under a Bomber.

import { gameScripts } from './game-replay.ts';

gameScripts({
  'game-move-a': { frames: 4431 },
  'game-move-b': { frames: 1817 },
  'game-mash-a': { frames: 2509 },
  'game-mash-b': { frames: 739, leaves: true },
  'game-mash-c': { frames: 2928 },
  'game-speed-a': { frames: 5409 },
  'game-count-b': { frames: 2951 },
});
