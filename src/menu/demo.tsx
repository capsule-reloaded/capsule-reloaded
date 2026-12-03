// The demo's few words over the game it plays (src/menu/modernPage.ts runs it after a while without input on the
// main menu): the logo's capsule, a Demo badge, and what to do. Nothing here is pressed: any key, button, click or
// tap ends the demo and brings the main menu back, without doing anything else.

import type { JSX } from 'preact';
import { useMenu } from './ctx.ts';
import { CapsuleMark } from './logo.tsx';

export function DemoOverlay(): JSX.Element {
  const { t } = useMenu();
  // one pill at the bottom: the game's picture has no room to spare at its top (its panels), and its sides are
  // only bars with one or two players
  return (
    <div class="screen demo-screen" aria-live="polite">
      <div class="demo-hint">
        <CapsuleMark class="demo-mark" angle={-24} />
        <span class="demo-badge">{t('demoBadge')}</span>
        <span>{t('demoHint')}</span>
      </div>
    </div>
  );
}
