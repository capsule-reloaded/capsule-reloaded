// After a match: who won, with each player's rounds (or the score and level of a game alone), and the way on:
// play again with the same players, change the players, or the main menu. A score or time that earns a place in
// the game's tables asks for a name first, typed or picked letter by letter with a remote or a gamepad, and is
// written into Settings.dat as the original's name entry writes it.

import type { JSX } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { useMenu, PLAYER_COLOURS, type ShownResult } from './ctx.ts';
import { Bug, Hints, Panel, Title } from './ui.tsx';
import { PlayerBug } from './players.tsx';
import { quickStart } from './local.tsx';
import { Icon } from './icons.tsx';
import { clock, dayLabel } from './daily.ts';
import { DailyStats, dailyPlayer, langTag, share, shareLine } from './dailyScreen.tsx';

/** the most a name holds (the original's 25 bytes, one for its end) */
const NAME_MAX = 24;
const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-.!'.split('');

/** Typing a name for the tables: the keyboard, or the letters on screen. */
function NameEntry(props: { result: ShownResult; onDone: (rank: number) => void }): JSX.Element {
  const ctx = useMenu();
  const { app, game, art, sound } = ctx;
  const [name, setName] = useState(() => app.lastNameTyped().slice(0, NAME_MAX));
  const input = useRef<HTMLInputElement>(null);
  const clean = (s: string) =>
    [...s.toUpperCase()]
      .filter((c) => c === ' ' || art.canWrite(c))
      .join('')
      .slice(0, NAME_MAX);
  const done = (typed: string | null) => {
    sound('ok');
    props.onDone(app.recordBest(props.result.raw, typed === null ? null : typed.trim()));
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        done(null);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);
  const add = (c: string) => {
    setName((n) => clean(n + c));
    sound('move');
  };
  return (
    <div class="name-entry">
      <Title text={game(45)} size={2} wrap />
      <span class="entry-ask">{game(46)}</span>
      <input
        ref={input}
        value={name}
        data-autofocus={ctx.device === 'keys' ? '' : undefined}
        maxLength={NAME_MAX}
        aria-label={game(46)}
        autoComplete="off"
        spellcheck={false}
        onInput={(e) => setName(clean((e.target as HTMLInputElement).value))}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            done(name);
          }
        }}
      />
      {/* (a touch screen types with its own keyboard: the letters on screen are for remotes and gamepads) */}
      {ctx.device === 'touch' ? (
        <button class="btn primary big" onClick={() => done(name)}>
          OK
        </button>
      ) : (
        <div class="letters" role="group">
          {LETTERS.map((c) => (
            <button onClick={() => add(c)}>{c}</button>
          ))}
          <button class="wide" onClick={() => add(' ')} aria-label="space">
            ␣
          </button>
          <button class="wide" onClick={() => setName((n) => n.slice(0, -1))} aria-label="delete">
            ⌫
          </button>
          <button class="wide ok" data-autofocus={ctx.device === 'keys' ? undefined : ''} onClick={() => done(name)}>
            OK
          </button>
        </div>
      )}
    </div>
  );
}

export function Result(): JSX.Element {
  const ctx = useMenu();
  const { t, game, result, app } = ctx;
  const quick = quickStart(ctx);
  const r = result;
  // (a daily challenge's time stays with the day: the game's own tables are for its own TIME CHALLENGE)
  const [entry, setEntry] = useState(() => !!r && !r.daily && !r.recorded && r.players === 1 && app.bestRank(r.raw) >= 0);
  const [rank, setRank] = useState(-1);
  let headline = t('gameOver');
  if (r && r.players > 1) headline = r.winner >= 0 ? t('winner', { name: r.names[r.winner] ?? t('player', { n: r.winner + 1 }) }) : t('draw');
  const timeMode = !!r && r.players === 1 && r.mode === 1;
  const time = (ms: number) => {
    const [m, s, h] = app.splitTime(ms);
    return `${m}:${String(s).padStart(2, '0')}.${String(h).padStart(2, '0')}`;
  };
  if (r?.daily) return <DailyResult />;
  return (
    <div class="screen result">
      <div class="result-box">
        <Panel colour="yellow" framed class="result-panel">
          {entry && r ? (
            <NameEntry
              result={r}
              onDone={(k) => {
                r.recorded = true;
                setRank(k);
                setEntry(false);
              }}
            />
          ) : (
            <>
              <div class="result-head">
                {r && r.winner >= 0 && <PlayerBug i={r.winner} size={4} mood="laugh" />}
                <Title text={headline} size={3} wrap />
                {rank >= 0 && <span class="badge">{`${game(timeMode ? 42 : 41)} · ${rank + 1}`}</span>}
              </div>
              {r && (
                <div class="result-rows">
                  {Array.from({ length: r.players }, (_, i) => (
                    <div class={`result-row ${i === r.winner ? 'win' : ''}`} style={{ ['--pc' as string]: PLAYER_COLOURS[i] }}>
                      <PlayerBug i={i} size={2.2} mood={i === r.winner ? 'laugh' : 'idle'} />
                      <Title text={r.names[i] ?? t('player', { n: i + 1 })} tone="white" size={1.3} wrap class="result-name" />
                      <span class="grow" />
                      {r.players > 1 ? (
                        <span class="result-num">
                          <Title text={String(r.rounds[i] ?? 0)} size={1.7} /> <small>{t('roundsWon')}</small>
                        </span>
                      ) : (
                        <span class="result-num">
                          {r.scores[0] > 0 && (
                            <>
                              <small>{game(timeMode ? 40 : 38)}</small>
                              <Title text={timeMode ? time(r.scores[0]) : String(r.scores[0])} size={1.7} />
                            </>
                          )}
                          <small>{game(39)}</small>
                          <Title text={String(r.level)} tone="white" size={1.4} />
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              )}
              <div class="row center result-acts">
                {quick && (
                  <button class="btn primary big" data-autofocus="" onClick={() => ctx.startLocal(quick.start)}>
                    ▶ {t('rematch')}
                  </button>
                )}
                <button class="btn" onClick={() => ctx.go('local')}>
                  {t('changePlayers')}
                </button>
                {rank >= 0 && (
                  <button class="btn" onClick={() => ctx.go('scores')}>
                    {t('scores')}
                  </button>
                )}
                <button class="btn" onClick={() => ctx.go('home')}>
                  {t('mainMenu')}
                </button>
              </div>
            </>
          )}
        </Panel>
      </div>
      <Hints />
    </div>
  );
}

/** The end of a daily challenge: the time (or not cleared), today's numbers, Share, and another try. */
function DailyResult(): JSX.Element {
  const ctx = useMenu();
  const { t } = ctx;
  const o = ctx.result!.daily!;
  const d = o.daily;
  const [shown, setShown] = useState('');
  const line = shareLine(ctx, d, o.record);
  return (
    <div class="screen result">
      <div class="result-box daily-result">
        <Panel colour="yellow" framed class="result-panel">
          <div class="result-head">
            <span class="daily-kicker">
              <Icon name="calendar" /> {t('daily')} · {dayLabel(d, langTag(ctx))}
            </span>
            {o.ms > 0 && <Bug colour={2} size={3.4} mood="laugh" />}
            <Title text={o.ms > 0 ? t('dailyCleared', { time: clock(o.ms) }) : t('dailyNotCleared')} size={2.6} wrap />
            {o.newBest && <span class="badge">{t('dailyNewBest')}</span>}
          </div>
          <DailyStats record={o.record} />
          {shown && <div class="share-line">{shown}</div>}
          <div class="row center result-acts">
            <button
              class="btn primary big"
              data-autofocus=""
              onClick={() => ctx.startLocal({ players: [dailyPlayer(ctx)], mode: 1, levels: [d.level], roundsToWin: 3, sameDraw: false, daily: d })}
            >
              ▶ {t('rematch')}
            </button>
            <button
              class="btn"
              onClick={async () => {
                if (!(await share(ctx, line))) setShown(line);
              }}
            >
              <Icon name="share" /> {t('share')}
            </button>
            <button class="btn" onClick={() => ctx.go('home')}>
              {t('mainMenu')}
            </button>
          </div>
        </Panel>
      </div>
      <Hints />
    </div>
  );
}
