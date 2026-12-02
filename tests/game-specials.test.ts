// The special capsules against the original (see game-replay.ts): Bombers and their bombs, Flashers, teasing
// capsules and reward capsules, brought on by the game's cheat keys.

import { gameScripts } from './game-replay.ts';

gameScripts({
  'game-bomber-a': { frames: 6012 },
  'game-flasher-a': { frames: 6012 },
  'game-teaser-a': { frames: 7009 },
});
