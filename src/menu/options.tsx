// Options: the game's own music and sound volumes (the same bytes of Settings.dat as SETTINGS, SOUNDS), its
// language (the same choice as its language list), full screen, and the way to the original menus and the 2008
// mode.

import type { JSX } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { useMenu } from './ctx.ts';
import { Hints, Panel, Stepper, Toggle, TopBar } from './ui.tsx';
import { Icon } from './icons.tsx';

/** The game's repository: its code, its releases and its issues. */
export const REPO_URL = 'https://github.com/capsule-reloaded/capsule-reloaded';

const STEPS = Array.from({ length: 11 }, (_, i) => ({ value: i * 1000, label: `${i * 10} %` }));

/** A page of this game with another address (the original menus: ?classic, the 2008 mode: ?2008). */
export function pageWith(query: string): string {
  return `${location.pathname}?${query}`;
}

/** Options > 2008 mode > Pure original: kept on this device. */
const PURE_KEY = 'capsule.modern.pure2008';

export function pure2008(): boolean {
  try {
    return localStorage.getItem(PURE_KEY) === '1';
  } catch {
    return false;
  }
}

function setPure2008(on: boolean): void {
  try {
    localStorage.setItem(PURE_KEY, on ? '1' : '0');
  } catch {
    // (a browser that keeps nothing: the choice lasts for this visit's screen only)
  }
}

/**
 * The page of the 2008 mode, one button as in Boom Buds: the 2008 game with its menus and today's fixes (`?classic`),
 * or, with Pure original on, everything as in 2008 but the worst bugs (`?2008`).
 */
export function mode2008Page(): string {
  return pageWith(pure2008() ? '2008' : 'classic');
}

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
            <Toggle
              label={t('pure2008')}
              help={t('pure2008Help')}
              value={pure2008()}
              onChange={(on) => {
                setPure2008(on);
                redraw((x) => x + 1);
              }}
            />
            <div class="row wrap">
              <a class="btn" href={mode2008Page()}>
                <Icon name="retro" /> {t('mode2008')}
              </a>
            </div>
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
