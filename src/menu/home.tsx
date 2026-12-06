// The main menu: the Reloaded title, Play (and Play again with the last line-up, in one press), Online, and the
// other screens, over the live background.

import type { JSX } from 'preact';
import { useMenu, PLAYER_BUGS } from './ctx.ts';
import { Bug, Hints, Modal, Title } from './ui.tsx';
import { Icon } from './icons.tsx';
import { Logo } from './logo.tsx';
import { quickStart } from './local.tsx';
import { clock, dailyOf, dailyView } from './daily.ts';
import { langTag } from './dailyScreen.tsx';
import { isTvApp } from '../input/sets.ts';
import { mode2008Page, REPO_URL } from './options.tsx';

/** The GitHub mark (the same as Boom Buds'). */
function GitHubMark(): JSX.Element {
  return (
    <svg class="ico" viewBox="0 0 16 16" aria-hidden="true">
      <path fill="currentColor" d="M8 0c4.42 0 8 3.58 8 8a8.013 8.013 0 0 1-5.45 7.59c-.4.08-.55-.17-.55-.38 0-.27.01-1.13.01-2.2 0-.75-.25-1.23-.54-1.48 1.78-.2 3.65-.88 3.65-3.95 0-.88-.31-1.59-.82-2.15.08-.2.36-1.02-.08-2.12 0 0-.67-.22-2.2.82-.64-.18-1.32-.27-2-.27-.68 0-1.36.09-2 .27-1.53-1.03-2.2-.82-2.2-.82-.44 1.1-.16 1.92-.08 2.12-.51.56-.82 1.28-.82 2.15 0 3.06 1.86 3.75 3.64 3.95-.23.2-.44.55-.51 1.07-.46.21-1.61.55-2.33-.66-.15-.24-.6-.83-1.23-.82-.67.01-.27.38.01.53.34.19.73.9.82 1.13.16.45.68 1.31 2.69.94 0 .67.01 1.3.01 1.49 0 .21-.15.45-.55.38A7.995 7.995 0 0 1 0 8c0-4.42 3.58-8 8-8Z" />
    </svg>
  );
}

export function Home(props: { askLeave: boolean; onLeaveAnswer: (yes: boolean) => void }): JSX.Element {
  const ctx = useMenu();
  const { t, go } = ctx;
  const quick = quickStart(ctx);
  const today = dailyOf();
  const dailyRec = dailyView(today);
  const date = new Date(today.day * 86400000);
  const dayNum = date.getUTCDate();
  let month = '';
  try {
    month = new Intl.DateTimeFormat(langTag(ctx), { month: 'short', timeZone: 'UTC' }).format(date).replace('.', '');
  } catch {
    month = String(date.getUTCMonth() + 1);
  }
  return (
    <div class="screen home">
      <div class="home-title">
        <Logo />
      </div>
      <nav class="home-menu" aria-label="main menu">
        <div class="home-main">
          {/* the main action, as the game's own: a big yellow capsule of a button */}
          <button class="tile big play" data-autofocus="" onClick={() => go('local')}>
            {/* the game's three bugs, waiting for the players (the logo above already has the capsule) */}
            <span class="tile-art play-bugs">
              <Bug colour={1} size={2.5} shadow="warm" />
              <Bug colour={0} size={3.1} shadow="warm" />
              <Bug colour={2} size={2.5} shadow="warm" />
            </span>
            <span class="tile-text">
              <span class="play-word">{t('play')}</span>
              <small>{t('playSub')}</small>
            </span>
            <span class="go" aria-hidden="true">
              ▶
            </span>
          </button>
          {quick && (
            <button
              class="tile again"
              onClick={() => {
                ctx.startLocal(quick.start);
              }}
              aria-label={`${t('playAgain')}: ${quick.label}`}
            >
              <span class="tile-art bugs">
                {quick.start.players.map((_, i) => (
                  <Bug colour={PLAYER_BUGS[i]} size={1.9} tint={i === 3 ? 'hue-rotate(-95deg) saturate(1.3)' : undefined} />
                ))}
              </span>
              <span class="tile-text">
                <Title text={t('playAgain')} tone="white" size={1.6} />
                <small>{quick.label}</small>
              </span>
            </button>
          )}
          <div class="home-pair">
            <button class="tile" onClick={() => go('online')}>
              <span class="tile-art badge-ico">
                <Icon name="globe" />
              </span>
              <span class="tile-text">
                <Title text={t('online')} tone="white" size={1.6} />
                <small>{t('onlineSub')}</small>
              </span>
            </button>
            {/* the daily challenge: today's date on a little calendar page, and this device's best of the day */}
            <button class="tile daily-tile" onClick={() => go('daily')}>
              <span class="tile-art">
                <span class="cal-page" aria-hidden="true">
                  <small>{month}</small>
                  <b>{dayNum}</b>
                </span>
              </span>
              <span class="tile-text">
                <Title text={t('daily')} tone="white" size={1.6} />
                <small>
                  {dailyRec.best > 0 ? t('dailyBestSub', { time: clock(dailyRec.best) }) : t('dailySub')}
                  {dailyRec.streak > 1 ? ` · 🔥 ${dailyRec.streak}` : ''}
                </small>
              </span>
            </button>
          </div>
        </div>
        <div class="home-small">
          <button class="chip" onClick={() => go('howto')}>
            <Icon name="help" />
            <span>{t('howto')}</span>
          </button>
          <button class="chip" onClick={() => go('controls')}>
            <Icon name="pad" />
            <span>{t('controls')}</span>
          </button>
          <button class="chip" onClick={() => go('scores')}>
            <Icon name="cup" />
            <span>{t('scores')}</span>
          </button>
          <button class="chip" onClick={() => go('options')}>
            <Icon name="gear" />
            <span>{t('options')}</span>
          </button>
        </div>
        {/* out of the way in the top right corner, as in Boom Buds: the 2008 mode (Options says which: with today's
            fixes, or the pure original), GitHub, and on the TV app the way out */}
        <div class="home-foot">
          <a class="mode2008" href={mode2008Page()}>
            <span class="edge2008" aria-hidden="true" />
            <Icon name="retro" />
            <span>{t('mode2008')}</span>
          </a>
          {/* the TV app: leave it (here, not alone on a row of its own under the four buttons) */}
          {isTvApp() && (
            <button class="foot-link" onClick={() => props.onLeaveAnswer(true)}>
              <Icon name="exit" />
              <span>{t('leave')}</span>
            </button>
          )}
          {/* (the TV app has no browser to open it in) */}
          {!isTvApp() && (
            <a class="foot-link gh" href={REPO_URL} target="_blank" rel="noopener" aria-label="Capsule Reloaded on GitHub">
              <GitHubMark />
              <span>GitHub</span>
            </a>
          )}
        </div>
      </nav>
      <Hints />
      {props.askLeave && (
        <Modal title={t('leaveAsk')} onClose={() => props.onLeaveAnswer(false)}>
          <div class="row center">
            <button class="btn primary" data-autofocus="" onClick={() => props.onLeaveAnswer(false)}>
              {t('stay')}
            </button>
            <button class="btn" onClick={() => props.onLeaveAnswer(true)}>
              {t('leave')}
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
