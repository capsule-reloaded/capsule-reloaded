// Two players against the original (see game-replay.ts): matches of one and two rounds, the tick of both
// fields, and the two kinds of finish in which both fields top out at the same moment.

import { gameScripts } from './game-replay.ts';

gameScripts({
  'game-2p-a': { frames: 5395, leaves: true },
  'game-2p-b': { frames: 9126, leaves: true },
  'game-2p-tick': { frames: 2789, leaves: true },
  'game-2p-tie': { frames: 713, leaves: true },
  'game-2p-tie-b': { frames: 713, leaves: true },
});
