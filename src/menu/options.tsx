// Options: the game's own music and sound volumes (the same bytes of Settings.dat as SETTINGS, SOUNDS), its
// language (the same choice as its language list), full screen, and the way to the original menus and the 2008
// mode.

import type { JSX } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { useMenu } from './ctx.ts';
import { Hints, Panel, Stepper, Toggle, TopBar } from './ui.tsx';
import { Icon } from './icons.tsx';

const STEPS = Array.from({ length: 11 }, (_, i) => ({ value: i * 1000, label: `${i * 10} %` }));

/** A page of this game with another address (the original menus: ?classic, the 2008 mode: ?2008). */
export function pageWith(query: string): string {
  return `${location.pathname}?${query}`;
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

  /** The two volumes as the game's SOUNDS screen sets them (round to its steps of 10 %). */
  const setVolumes = (effects: number, music: number) => {
    st.volume = effects;
    st.musicVolume = music;
    if (!app.soundStarted && (effects > 0 || music > 0)) app.startSound();
    else if (app.fixes.musicVolume) app.applyVolumes();
    else app.applyVolume(effects);
    app.saveSettings();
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
          <Panel title={t('classicTitle')} colour="yellow">
            <p class="muted">{t('classicText')}</p>
            <div class="row wrap">
              <a class="btn" href={pageWith('classic')}>
                <Icon name="retro" /> {t('originalMenus')}
              </a>
              <a class="btn" href={pageWith('2008')}>
                <Icon name="retro" /> {t('mode2008')}
              </a>
            </div>
          </Panel>
          <Panel title={t('about')}>
            <p class="muted">{t('aboutText')}</p>
          </Panel>
        </div>
      </div>
      <Hints />
    </div>
  );
}
