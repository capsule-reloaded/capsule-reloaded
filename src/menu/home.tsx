// The main menu: the Reloaded title, Play (and Play again with the last line-up, in one press), Online, and the
// other screens, over the live background.

import type { JSX } from 'preact';
import { useMenu, PLAYER_BUGS } from './ctx.ts';
import { Bug, Hints, Modal, PixelText } from './ui.tsx';
import { Icon } from './icons.tsx';
import { quickStart } from './local.tsx';
import { isTvApp } from '../input/sets.ts';

export function Home(props: { askLeave: boolean; onLeaveAnswer: (yes: boolean) => void }): JSX.Element {
  const ctx = useMenu();
  const { t, go, art } = ctx;
  const quick = quickStart(ctx);
  return (
    <div class="screen home">
      <div class="home-title">
        <img class="title-pic" src={art.title} alt="Capsule SE, Reloaded edition" draggable={false} />
      </div>
      <nav class="home-menu panel frame-blue" aria-label="main menu">
        <div class="home-main">
          <button class="tile big" data-autofocus="" onClick={() => go('local')}>
            <span class="tile-art">
              <img class="cap-spin" src={art.capsule(3)} alt="" draggable={false} />
            </span>
            <span class="tile-text">
              <PixelText text={t('play').toUpperCase()} tone="gold" size={2.1} />
              <small>{t('playSub')}</small>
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
                <PixelText text={t('playAgain').toUpperCase()} tone="white" size={1.5} />
                <small>{quick.label}</small>
              </span>
            </button>
          )}
          <button class="tile" onClick={() => go('online')}>
            <span class="tile-art">
              <Icon name="globe" />
            </span>
            <span class="tile-text">
              <PixelText text={t('online').toUpperCase()} tone="white" size={1.5} />
              <small>{t('onlineSub')}</small>
            </span>
          </button>
        </div>
        <div class="home-small">
          <button class="chip" onClick={() => go('howto')}>
            <Bug colour={2} size={1.5} />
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
          {isTvApp() && (
            <button class="chip ghost" onClick={() => props.onLeaveAnswer(true)}>
              <Icon name="exit" />
              <span>{t('leave')}</span>
            </button>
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
