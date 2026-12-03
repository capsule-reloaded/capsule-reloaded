// Options: the game's own music and sound volumes (the same bytes of Settings.dat as SETTINGS, SOUNDS), its
// language (the same choice as its language list), full screen, and the way to the original menus and the 2008
// mode.

import type { JSX } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { useMenu } from './ctx.ts';
import { Hints, Panel, Stepper, Toggle, TopBar } from './ui.tsx';
import { mode2008On, mode2008Page, pure2008, setMode2008, setPure2008 } from '../platform/modes.ts';

/** The game's repository: its code, its releases and its issues. */
export const REPO_URL = 'https://github.com/capsule-reloaded/capsule-reloaded';

const STEPS = Array.from({ length: 11 }, (_, i) => ({ value: i * 1000, label: `${i * 10} %` }));

/** A page of this game with another address (the original menus: ?classic, the 2008 mode: ?2008). */
export function pageWith(query: string): string {
  return `${location.pathname}?${query}`;
}

export { mode2008Page } from '../platform/modes.ts';

export function Options(): JSX.Element {
  const ctx = useMenu();
  const { t, game, app } = ctx;
  const st = app.settings;
  const [, redraw] = useState(0);
  const [full, setFull] = useState(!!document.fullscreenElement);
  useEffect(() => {
    const f = () => setFull(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', f);
    return () => document.removeEventListener('fullscreenchange', f);
  }, []);

  /**
   * The two volumes (0..10000, the settings' scale) as Enter on the game's SOUND VOLUME screen sets them: the same
   * bytes, the same sound system (app.setVolumes, which also brings the sound back after a match played with the
   * sound off).
   */
  const setVolumes = (effects: number, music: number) => {
    app.setVolumes(effects / 100, music / 100);
    redraw((x) => x + 1);
  };
  const round = (v: number) => Math.round(v / 1000) * 1000;

  return (
    <div class="screen options">
      <TopBar title={t('options')} />
      <div class="body cols-2">
        <div class="col">
          <Panel title={t('sound')}>
            <Stepper
              label={game(52)}
              value={round(st.musicVolume)}
              options={STEPS}
              onChange={(v) => {
                setVolumes(st.volume, v);
                if (v > 0) ctx.playMusic();
              }}
            />
            <Stepper label={game(51)} value={round(st.volume)} options={STEPS} onChange={(v) => {
              setVolumes(v, st.musicVolume);
              ctx.sound('ok');
            }} />
          </Panel>
          <Panel title={t('language')}>
            <div class="langs">
              {app.language.names.map((name, i) => (
                <button
                  class={`lang ${app.language.current === i ? 'on' : ''}`}
                  aria-pressed={app.language.current === i}
                  data-autofocus={app.language.current === i ? '' : undefined}
                  onClick={() => {
                    app.language.setLanguage(i);
                    ctx.redraw();
                  }}
                >
                  {name}
                </button>
              ))}
            </div>
          </Panel>
          <Panel title={t('display')}>
            <Toggle
              label={t('fullscreen')}
              value={full}
              onChange={(on) => {
                if (on) void document.documentElement.requestFullscreen?.({ navigationUI: 'hide' }).catch(() => {});
                else void document.exitFullscreen().catch(() => {});
              }}
            />
          </Panel>
        </div>
        <div class="col">
          <Panel title={t('mode2008')}>
            <p class="muted">{t('classicText')}</p>
            {/* one switch, as Boom Buds' 1997 mode; its own choice (Pure original) and the way in only once it is on */}
            <Toggle
              label={t('mode2008Toggle')}
              help={t('mode2008Help')}
              value={mode2008On()}
              onChange={(on) => {
                setMode2008(on);
                redraw((x) => x + 1);
              }}
            />
            {mode2008On() && (
              <div class="sub-options">
                <Toggle
                  label={t('pure2008')}
                  help={t('pure2008Help')}
                  value={pure2008()}
                  onChange={(on) => {
                    setPure2008(on);
                    redraw((x) => x + 1);
                  }}
                />
                <a class="mode2008 go2008" href={mode2008Page()}>
                  ▶ {t('mode2008')}
                </a>
              </div>
            )}
          </Panel>
          <Panel title={t('about')}>
            <p class="muted">{t('aboutText')}</p>
            <p class="owners">{t('ownersNote')}</p>
            <p class="muted">
              {t('repoLink')}:{' '}
              <a class="repo-link" href={REPO_URL} target="_blank" rel="noopener">
                {REPO_URL.replace(/^https:\/\//, '')}
              </a>
            </p>
          </Panel>
        </div>
      </div>
      <Hints />
    </div>
  );
}
