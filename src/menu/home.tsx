// The main menu: the Reloaded title, Play (and Play again with the last line-up, in one press), Online, and the
// other screens, over the live background.

import type { JSX } from 'preact';
import { useMenu, PLAYER_BUGS } from './ctx.ts';
import { Bug, Hints, Modal, Title } from './ui.tsx';
import { Icon } from './icons.tsx';
import { Logo } from './logo.tsx';
import { quickStart } from './local.tsx';
import { isTvApp } from '../input/sets.ts';
import { pageWith, REPO_URL } from './options.tsx';

export function Home(props: { askLeave: boolean; onLeaveAnswer: (yes: boolean) => void }): JSX.Element {
  const ctx = useMenu();
  const { t, go } = ctx;
  const quick = quickStart(ctx);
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
              <Bug colour={1} size={2.5} />
              <Bug colour={0} size={3.1} />
              <Bug colour={2} size={2.5} />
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
          <button class="tile" onClick={() => go('online')}>
            <span class="tile-art badge-ico">
              <Icon name="globe" />
            </span>
            <span class="tile-text">
              <Title text={t('online')} tone="white" size={1.6} />
              <small>{t('onlineSub')}</small>
            </span>
          </button>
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
        {/* the other ways to play, one press away as in Boom Buds: the original menus (today's fixes) and the 2008 mode */}
        <div class="home-foot">
          <a class="foot-link" href={pageWith('classic')}>
            <Icon name="retro" />
            <span>{t('originalMenus')}</span>
          </a>
          <a class="foot-link" href={pageWith('2008')}>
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
            <a class="foot-link" href={REPO_URL} target="_blank" rel="noopener" aria-label="Capsule Reloaded on GitHub">
              <Icon name="link" />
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
