// Two players against the original, the long recordings (see game-replay.ts): level 20 on both sides with
// teasing capsules, a start with bugs that never appeared, random key mashing on both key sets, and the same
// mashing with every key let go at the moment a capsule sinks into the one below it (game-2p-mash-nokeys).

import { gameScripts } from './game-replay.ts';

gameScripts({
  'game-2p-c': { frames: 9033 },
  'game-2p-d': { frames: 6180 },
  'game-2p-mash': { frames: 6739, leaves: true },
  'game-2p-mash-nokeys': { frames: 972 },
});
