// The daily challenge's screen: today's level, what this device has done today (best time, attempts, days in a
// row), who plays, Start, and Share once there is something to share. The challenge itself: src/menu/daily.ts.

import type { JSX } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { useMenu, type MenuContext } from './ctx.ts';
import { Hints, Panel, PixelText, Title, TopBar } from './ui.tsx';
import { ControlPicker, setIcon } from './players.tsx';
import { Icon } from './icons.tsx';
import { clock, dailyOf, dailyView, dayLabel, loadDaily, msToNext, setDailyControls, SITE, type Daily, type DailyRecord } from './daily.ts';
import { firstPlayer, playingNow } from './local.tsx';
import { loadLineup } from '../input/lineup.ts';
import { isTvApp, setHere } from '../input/sets.ts';

const LANGS = ['en', 'fi', 'sv', 'de', 'fr', 'es', 'it'];

/** The language tag of the game's language (dates are written in it). */
export function langTag(ctx: MenuContext): string {
  return LANGS[ctx.lang] ?? 'en';
}

/** Who plays the challenge: the controls chosen for it if they are here, else the first player of the line-up. */
export function dailyPlayer(ctx: MenuContext): string {
  const r = loadDaily();
  const own = r.ctl ? ctx.prefs.find(r.ctl) : null;
  if (own && own.kind !== 'cpu' && setHere(own, ctx.keyboards, ctx.touchScreen)) return own.id;
  const first = playingNow(ctx, loadLineup().players).find((id) => ctx.prefs.find(id)?.kind !== 'cpu');
  return first ?? firstPlayer(ctx);
}

/** The line people share: the game, the day, how it went, the streak, where to play. */
export function shareLine(ctx: MenuContext, d: Daily, r: DailyRecord): string {
  const date = dayLabel(d, langTag(ctx));
  const what = r.best > 0 ? ctx.t('dailyShareDone', { date, level: d.level, time: clock(r.best) }) : ctx.t('dailyShareNot', { date, level: d.level });
  return `Capsule Reloaded · ${what}${r.streak > 1 ? ` · 🔥 ${r.streak}` : ''} · ${SITE}`;
}

/**
 * Share: the system's share sheet where there is one (phones), else the clipboard. The TV app has neither: there
 * the line is shown, to be read out or photographed (`onShown`).
 */
export async function share(ctx: MenuContext, line: string): Promise<boolean> {
  if (isTvApp()) return false;
  const nav = navigator as Navigator & { share?: (d: { text: string }) => Promise<void> };
  if (nav.share && ctx.touchScreen) {
    try {
      await nav.share({ text: line });
      return true;
    } catch {
      /* closed, or refused: the clipboard instead */
    }
  }
  try {
    await navigator.clipboard.writeText(line);
    ctx.toast(ctx.t('copied'));
    return true;
  } catch {
    return false;
  }
}

/** Hours and minutes until the next challenge. */
function nextIn(ctx: MenuContext): string {
  const min = Math.ceil(msToNext() / 60000);
  return ctx.t('hoursMinutes', { h: Math.floor(min / 60), m: min % 60 });
}

/** The three numbers of the day. */
export function DailyStats(props: { record: DailyRecord }): JSX.Element {
  const { t } = useMenu();
  const r = props.record;
  return (
    <div class="daily-stats">
      <div class="stat">
        <small>{t('dailyBest')}</small>
        <PixelText text={r.best > 0 ? clock(r.best) : '-:--.--'} tone={r.best > 0 ? 'gold' : 'dim'} size={1.6} />
      </div>
      <div class="stat">
        <small>{t('dailyAttempts')}</small>
        <PixelText text={String(r.attempts)} tone="white" size={1.6} />
      </div>
      <div class="stat">
        <small>{t('dailyStreak')}</small>
        <span class="streak">
          <span class="flame" aria-hidden="true">
            🔥
          </span>
          <PixelText text={String(r.streak)} tone={r.streak > 0 ? 'gold' : 'dim'} size={1.6} />
        </span>
      </div>
    </div>
  );
}

export function DailyScreen(): JSX.Element {
  const ctx = useMenu();
  const { t, game } = ctx;
  const d = dailyOf();
  const record = dailyView(d);
  const [player, setPlayer] = useState(() => dailyPlayer(ctx));
  const [picker, setPicker] = useState(false);
  const [shown, setShown] = useState('');
  const [, tick] = useState(0);
  // the countdown to the next challenge, once a minute
  useEffect(() => {
    const id = setInterval(() => tick((x) => x + 1), 30000);
    return () => clearInterval(id);
  }, []);
  const set = ctx.prefs.find(player);
  const start = () => ctx.startLocal({ players: [player], mode: 1, levels: [d.level], roundsToWin: 3, sameDraw: false, daily: d });
  useEffect(() => {
    ctx.setStartAction(start);
    return () => ctx.setStartAction(null);
  });
  const line = shareLine(ctx, d, record);
  return (
    <div class="screen daily">
      <TopBar title={t('daily')} />
      <div class="daily-body">
        <Panel class="daily-panel">
          <div class="daily-date">
            <Icon name="calendar" class="ico cal" />
            <Title text={dayLabel(d, langTag(ctx), true)} tone="white" size={1.5} />
          </div>
          <div class="daily-level">
            <PixelText text={`${game(39)} ${d.level}`} tone="gold" size={2.6} />
            <PixelText text={game(32)} tone="blue" size={1.2} />
          </div>
          <p class="daily-rule">{t('dailyRule')}</p>
          <DailyStats record={record} />
          <div class="daily-acts">
            <button class="btn primary big" data-autofocus="" onClick={start}>
              <Icon name="play" /> {record.attempts ? t('rematch') : t('start')}
            </button>
            {record.attempts > 0 && (
              <button
                class="btn big"
                onClick={async () => {
                  if (!(await share(ctx, line))) setShown(line);
                }}
              >
                <Icon name="share" /> {t('share')}
              </button>
            )}
          </div>
          {shown && <div class="share-line">{shown}</div>}
          <div class="daily-foot">
            <button class="btn small ghost" onClick={() => setPicker(true)}>
              {setIcon(set)} {t('playsWith', { name: ctx.setName(set) })}
            </button>
            <span class="muted small">{t('dailyNext', { time: nextIn(ctx) })}</span>
          </div>
        </Panel>
      </div>
      <Hints />
      {picker && (
        <ControlPicker
          current={player}
          used={[]}
          onClose={() => setPicker(false)}
          onPick={(id) => {
            setDailyControls(id);
            setPlayer(id);
            setPicker(false);
          }}
        />
      )}
    </div>
  );
}
