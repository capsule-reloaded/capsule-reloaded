// The pause menu of a local match on the modern page, over the game, which waits underneath (no frame of it runs
// while this is open, src/menu/modernPage.ts): Continue, Start again, the volumes, who plays with what, and
// Leave the match (asked first). Network matches keep the game's own pause panel: it is part of the game every
// machine plays (src/net/netMatch.ts), so it pauses everybody as it always has.

import type { JSX } from 'preact';
import { useState } from 'preact/hooks';
import { useMenu } from './ctx.ts';
import { Hints, Modal, Panel, Stepper, Title } from './ui.tsx';
import { PlayerBug, SetKeys, setIcon } from './players.tsx';
import { Icon } from './icons.tsx';
import { PixelText } from './ui.tsx';

const STEPS = Array.from({ length: 11 }, (_, i) => ({ value: i * 1000, label: `${i * 10} %` }));

export function Pause(): JSX.Element | null {
  const ctx = useMenu();
  const { t, game, app } = ctx;
  const host = ctx.pause;
  const [asking, setAsking] = useState(false);
  const [, redraw] = useState(0);
  if (!host) return null;
  const st = app.settings;
  const round = (v: number) => Math.round(v / 1000) * 1000;
  const setVolumes = (effects: number, music: number) => {
    app.setVolumes(effects / 100, music / 100);
    redraw((x) => x + 1);
  };
  const players = host.players();
  return (
    <div class="screen pause-screen">
      <div class="pause-box">
        <div class="pause-head">
          <Title text={t('pauseTitle')} size={2.4} />
        </div>
        <div class="pause-grid">
          <div class="pause-actions">
            <button class="btn primary big" data-autofocus="" onClick={() => host.resume()}>
              <Icon name="play" /> {t('resume')}
            </button>
            <button class="btn big" onClick={() => host.restart()}>
              <Icon name="restart" /> {t('restart')}
            </button>
            <button class="btn big danger" onClick={() => setAsking(true)}>
              <Icon name="exit" /> {t('leaveMatch')}
            </button>
          </div>
          <div class="pause-side">
            <Panel title={t('sound')}>
              <Stepper label={game(52)} value={round(st.musicVolume)} options={STEPS} onChange={(v) => setVolumes(st.volume, v)} />
              <Stepper
                label={game(51)}
                value={round(st.volume)}
                options={STEPS}
                onChange={(v) => {
                  setVolumes(v, st.musicVolume);
                  ctx.sound('ok');
                }}
              />
            </Panel>
            <Panel title={t('controls')}>
              <div class="pause-players">
                {players.map((s, i) => (
                  <div class="pp-row">
                    <PlayerBug i={i} size={1.8} />
                    <PixelText text={t('player', { n: i + 1 }).toUpperCase()} tone="white" size={1} />
                    <span class="pp-dev">
                      {setIcon(s)} {ctx.setName(s)}
                    </span>
                    <span class="grow" />
                    {s && s.kind !== 'cpu' && <SetKeys set={s} />}
                  </div>
                ))}
              </div>
            </Panel>
          </div>
        </div>
      </div>
      <Hints />
      {asking && (
        <Modal title={t('leaveMatchAsk')} onClose={() => setAsking(false)}>
          <p class="muted">{t('leaveMatchText')}</p>
          <div class="row center">
            <button class="btn primary" data-autofocus="" onClick={() => setAsking(false)}>
              {t('stay')}
            </button>
            <button class="btn danger" onClick={() => host.leave()}>
              {t('leaveMatch')}
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
