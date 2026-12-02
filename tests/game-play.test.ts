// Whole stretches of play against the original (see game-replay.ts): a planner that makes lines, chains and bug
// kills from level 1 and from level 14, and a long game from level 10 with random mashing. The longest
// recordings (game-soak-a, game-soak-b, game-play-b) are left to tools/dev/replay.ts to keep this run short.

import { gameScripts } from './game-replay.ts';

gameScripts({
  'game-play-a': { frames: 7009 },
  'game-play-c': { frames: 6009 },
  'game-soak-c': { frames: 4655, leaves: true },
  'game-pause-tick': { frames: 2802 },
});
