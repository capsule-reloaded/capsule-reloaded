// Pause and the ways out of the game against the original (see game-replay.ts).

import { gameScripts } from './game-replay.ts';

gameScripts({
  'game-pause-a': { frames: 1818, leaves: true },
  'game-pause-quit': { frames: 265, leaves: true },
  'game-pause-2p': { frames: 1100, leaves: true },
  'game-pause-time': { frames: 920, leaves: true },
  'game-exit-tick': { frames: 2188, leaves: true },
  'game-count-a': { frames: 6325 },
});
