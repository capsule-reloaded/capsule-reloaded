// Local game: up to four players on this screen. Players join by pressing a key of a free keyboard set or holding
// a gamepad button; each card shows the player's device, a live test of their buttons and their start level. One
// player chooses NORMAL or TIME CHALLENGE; two or more the rounds to win. The line-up is kept (src/input/lineup.ts)
// for Play again on the main menu and for the next visit: a player whose device is not here waits, and comes
// back with it.

import type { JSX } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { useMenu, DIFFICULTY_NAMES, PLAYER_COLOURS, type LocalStart, type MenuContext } from './ctx.ts';
import { Hints, Panel, Stepper, Title, Toggle, TopBar } from './ui.tsx';
import { ControlPicker, PlayerBug, PlayerCard, useDeviceChanges, useJoinListener } from './players.tsx';
import { Icon } from './icons.tsx';
import { levelOf, loadLineup, saveLineup, LEVEL_MAX, ROUNDS_MAX, type Lineup } from '../input/lineup.ts';
import { MAX_PLAYERS } from '../input/bits.ts';
import { connectedPads, padSetId, remoteInUse, TV_REMOTE } from '../input/gamepads.ts';
import { cpuId, cpuNumber, isTvApp, setHere, setsClash, shareTouch, touchSet, type ControlSet } from '../input/sets.ts';


/**
 * Whether the app's "TV remote" is only the Back key of a device used by touch (a tablet, a car's head unit): a
 * finger has touched the menus, and no remote has sent OK or an arrow. Nobody plays with it then. A remote that
 * is used is a controller everywhere, and a TV is never touched, whatever it says of its screen.
 */
function backKeyOnly(ctx: MenuContext): boolean {
  return isTvApp() && ctx.touchScreen && ctx.touched && !remoteInUse();
}

/**
 * The first player of a device: a gamepad on a TV (else its remote), the touch buttons on a phone, the arrow keys
 * elsewhere. The app used by touch with no remote: a gamepad, else the touch buttons.
 */
export function firstPlayer(ctx: MenuContext): string {
  const pads = connectedPads();
  const remoteOnly = pads.every((p) => p.id === TV_REMOTE);
  if (isTvApp() && pads.length && !(remoteOnly && backKeyOnly(ctx))) return padSetId(pads.find((p) => p.id !== TV_REMOTE) ?? pads[0]);
  if (ctx.touchScreen && !ctx.keyboards) return 'touch';
  return 'kb-arrows';
}

/** The players of a line-up who can play now: their device is here, nobody before them uses the same keys. */
export function playingNow(ctx: MenuContext, ids: string[]): string[] {
  const out: ControlSet[] = [];
  for (const id of ids) {
    const s = ctx.prefs.find(id);
    if (!s || !setHere(s, ctx.keyboards, ctx.touchScreen)) continue;
    if (out.some((o) => setsClash(o, s))) continue;
    out.push(s);
  }
  return out.slice(0, MAX_PLAYERS).map((s) => s.id);
}

/**
 * A line-up whose players `from` now have the controls `to` (the same players, in the same places): a start level
 * of a player's own goes with them to their new controls.
 */
function withControls(l: Lineup, from: readonly string[], to: readonly string[]): Lineup {
  const levels = { ...l.levels };
  from.forEach((id, i) => {
    if (to[i] === id || levels[id] === undefined) return;
    levels[to[i]] = levels[id];
    delete levels[id];
  });
  return { ...l, players: [...to], levels };
}

function startOf(l: Lineup, players: string[]): LocalStart {
  return {
    players,
    mode: players.length === 1 && l.mode === 1 ? 1 : 0,
    levels: players.map((id) => levelOf(l, id, players.length)),
    roundsToWin: l.rounds,
    sameDraw: players.length > 1 && l.sameDraw,
  };
}

/** The last line-up, if it can play again at once: what Play again starts, and how it reads. */
export function quickStart(ctx: MenuContext): { start: LocalStart; label: string } | null {
  const l = loadLineup();
  if (!l.players.length || !l.played) return null;
  const players = playingNow(ctx, l.players);
  if (!players.length) return null;
  const start = startOf(l, players);
  const names = players.map((id) => ctx.setName(ctx.prefs.find(id))).join(', ');
  const what = players.length === 1 ? `${ctx.game(31 + start.mode)} · ${ctx.game(39)} ${start.levels[0]}` : `${ctx.game(36)} ${start.roundsToWin}`;
  return { start, label: `${names} · ${what}` };
}

/**
 * What the game's picture will be: one field per player, left to right, each with its player's bug and start
 * level, on the 4:3 picture of one and two players or the wide one of three and four.
 */
function FieldsPreview(props: { players: string[]; levels: number[] }): JSX.Element {
  const { t, game } = useMenu();
  const n = Math.max(1, props.players.length);
  return (
    <div class={`fields-preview n${n}`} aria-label={t('fields')}>
      <div class="fp-screen">
        {Array.from({ length: n }, (_, i) => (
          <div class="fp-field" style={{ ['--pc' as string]: PLAYER_COLOURS[i] }}>
            <PlayerBug i={i} size={1.7} />
            <span class="fp-level">
              {game(39)} {props.levels[i] ?? 1}
            </span>
          </div>
        ))}
      </div>
      <small>{t('fields')}</small>
    </div>
  );
}

export function LocalGame(): JSX.Element {
  const ctx = useMenu();
  const { t, game, prefs, sound, toast } = ctx;
  const [lineup, setLineup] = useState<Lineup>(() => {
    const l = loadLineup();
    if (!playingNow(ctx, l.players).length) l.players = [firstPlayer(ctx), ...l.players.filter((p) => p !== firstPlayer(ctx))];
    return l;
  });
  const [picker, setPicker] = useState<string | 'add' | null>(null);
  useDeviceChanges();
  const shown = playingNow(ctx, lineup.players);
  const waiting = lineup.players.filter((id) => !shown.includes(id) && prefs.find(id)?.kind === 'pad');
  const canAdd = shown.length < MAX_PLAYERS;

  useEffect(() => saveLineup(lineup), [lineup]);

  const update = (f: (l: Lineup) => Lineup) => setLineup((l) => f({ ...l, levels: { ...l.levels } }));

  const add = (id: string) => {
    if (!canAdd) return;
    update((l) => {
      const now = playingNow(ctx, l.players);
      if (now.length >= MAX_PLAYERS || now.includes(id)) return l;
      // a new player goes after those who play now (a waiting player keeps their place further on); one who takes
      // a side of the touch screen shares it with the player who had all of it (shareTouch)
      const rest = l.players.filter((p) => p !== id && !now.includes(p));
      const players = [...now, id, ...rest];
      return withControls(l, players, shareTouch(players, now.length));
    });
    sound('ok');
    toast(t('joined', { name: ctx.setName(prefs.find(id)) }));
  };
  useJoinListener(canAdd && picker === null, shown, add);

  const remove = (id: string) =>
    update((l) => {
      // (a player left alone on a side of the touch screen has all of it again)
      const players = l.players.filter((p) => p !== id);
      return withControls(l, players, shareTouch(players));
    });

  /** A bot joins (Medium, or the difficulty of the last bot added), numbered apart from the line-up's other bots. */
  const addBot = () => {
    const taken = new Set(lineup.players.map(cpuNumber));
    let k = 1;
    while (taken.has(k)) k++;
    const last = [...shown].reverse().map((id) => prefs.find(id)).find((s) => s?.kind === 'cpu');
    add(cpuId(k, last?.cpu ?? 1));
  };

  /** A bot's difficulty: its control set id changes (cpu<n>.<d>), its place and its own level stay. */
  const setDifficulty = (id: string, d: number) =>
    update((l) => {
      const next = cpuId(cpuNumber(id), d);
      const levels = { ...l.levels };
      if (levels[id] !== undefined) {
        levels[next] = levels[id];
        delete levels[id];
      }
      return { ...l, players: l.players.map((p) => (p === id ? next : p)), levels };
    });
  const difficulties = DIFFICULTY_NAMES.map((k, i) => ({ value: i, label: t(k) }));

  const start = () => {
    if (!shown.length) {
      sound('no');
      return toast(t('needPlayer'), true);
    }
    saveLineup({ ...lineup, played: true });
    ctx.startLocal(startOf(lineup, shown));
  };
  useEffect(() => {
    ctx.setStartAction(start);
    return () => ctx.setStartAction(null);
  });

  const one = shown.length <= 1;
  const n = shown.length;
  const levelOptions = Array.from({ length: LEVEL_MAX }, (_, i) => ({ value: i + 1, label: String(i + 1) }));
  // each player's own level: only with two players or more, once the same level for everyone is off
  const ownLevels = !one && !lineup.sameLevel;
  const joinLines: string[] = [];
  // a touch screen has room for two: said first where there is nothing else to join with
  const touchLine = ctx.touchScreen && shown.filter((id) => touchSet(id)).length < 2 ? t('joinTouch') : null;
  const padsHere = connectedPads().some((p) => p.id !== TV_REMOTE);
  if (touchLine && !ctx.keyboards && !padsHere) joinLines.push(touchLine);
  if (ctx.keyboards) joinLines.push(t('joinKeys'));
  // (the app used by touch with no remote, on a tablet or a car's head unit: nothing to hold OK on)
  const remoteHere = isTvApp() && !backKeyOnly(ctx);
  if (padsHere || !remoteHere) joinLines.push(t('joinPads'));
  if (remoteHere) joinLines.push(t('joinRemote'));
  if (touchLine && !joinLines.includes(touchLine)) joinLines.push(touchLine);

  return (
    <div class="screen local">
      <TopBar
        title={t('localTitle')}
        right={
          <button class="btn primary big" data-autofocus="" onClick={start}>
            {t('start')} <span class="chev">▶</span>
          </button>
        }
      />
      <div class="local-body">
        <div class="cards">
          {Array.from({ length: MAX_PLAYERS }, (_, i) => {
            const id = shown[i];
            if (id) {
              const set = prefs.find(id);
              const own = lineup.levels[id];
              return (
                <PlayerCard index={i} set={set} onPick={set?.kind === 'cpu' ? undefined : () => setPicker(id)} onRemove={() => remove(id)}>
                  {set?.kind === 'cpu' && <Stepper label={t('difficulty')} value={set.cpu ?? 1} options={difficulties} onChange={(v) => setDifficulty(id, v)} />}
                  {ownLevels ? (
                    <div class="own-level">
                      <Stepper
                        label={game(39)}
                        value={levelOf(lineup, id, n)}
                        options={levelOptions}
                        onChange={(v) => update((l) => ({ ...l, levels: { ...l.levels, [id]: v } }))}
                      />
                      {own === undefined ? (
                        <span class="level-note">{t('levelShared')}</span>
                      ) : (
                        <button
                          class="btn small ghost level-reset"
                          onClick={() =>
                            update((l) => {
                              delete l.levels[id];
                              return { ...l };
                            })
                          }
                        >
                          ↺ {t('levelReset')}
                        </button>
                      )}
                    </div>
                  ) : null}
                </PlayerCard>
              );
            }
            if (i === shown.length) {
              return (
                <div class="pcard empty join" key={`join${i}`}>
                  <PlayerBug i={i} size={2.6} mood="laugh" />
                  <Title text={t('joinTitle')} tone="white" size={1.35} />
                  <ul class="join-how">
                    {joinLines.map((l) => (
                      <li>{l}</li>
                    ))}
                  </ul>
                  <button class="btn small" onClick={() => setPicker('add')}>
                    ＋ {t('addPlayer')}
                  </button>
                  <button class="btn small ghost add-bot" onClick={addBot}>
                    <Icon name="bot" /> {t('addBot')}
                  </button>
                </div>
              );
            }
            return (
              <div class="pcard empty" key={`empty${i}`} aria-hidden="true">
                <PlayerBug i={i} size={2.2} />
                <span class="empty-num">{t('player', { n: i + 1 })}</span>
              </div>
            );
          })}
        </div>
        {!!waiting.length && <div class="note">{t('waiting', { list: waiting.map((id) => ctx.setName(prefs.find(id))).join(', ') })}</div>}
        <div class="local-rules">
          <Panel title={one ? game(29) : `${n} ${game(30).replace(/^\d+\s*/, '')}`} class="rules-panel">
            <div class="rules-grid">
              <FieldsPreview players={shown} levels={shown.map((id) => levelOf(lineup, id, n))} />
              {one ? (
                <div class="rules-col">
                  <div class="mode-row">
                    {[0, 1].map((m) => (
                      <button class={`mode ${lineup.mode === m ? 'on' : ''}`} aria-pressed={lineup.mode === m} onClick={() => update((l) => ({ ...l, mode: m }))}>
                        <Title text={game(31 + m)} tone={lineup.mode === m ? 'gold' : 'white'} size={1.2} wrap />
                        <small>{m === 0 ? t('modeNormalHelp') : t('modeTimeHelp')}</small>
                      </button>
                    ))}
                  </div>
                  <Stepper label={game(33)} value={lineup.level} options={levelOptions} onChange={(v) => update((l) => ({ ...l, level: v }))} />
                </div>
              ) : (
                <div class="rules-col two">
                  <div class="rules-sub">
                    <Stepper
                      label={game(36)}
                      help={t('roundsHelp')}
                      value={lineup.rounds}
                      options={Array.from({ length: ROUNDS_MAX }, (_, i) => ({ value: i + 1, label: String(i + 1) }))}
                      onChange={(v) => update((l) => ({ ...l, rounds: v }))}
                    />
                    <Stepper label={game(33)} value={lineup.level} options={levelOptions} onChange={(v) => update((l) => ({ ...l, level: v }))} />
                  </div>
                  <div class="rules-sub">
                    <Toggle
                      class="same-level"
                      label={t('sameLevel')}
                      help={`${t('sameLevelHelp')} ${t('handicap')}`}
                      value={lineup.sameLevel}
                      onChange={(on) => update((l) => ({ ...l, sameLevel: on }))}
                    />
                    <Toggle class="same-draw" label={t('sameDraw')} help={t('sameDrawHelp')} value={lineup.sameDraw} onChange={(on) => update((l) => ({ ...l, sameDraw: on }))} />
                    {n > 2 && <div class="small muted">{t('wideNote')}</div>}
                  </div>
                </div>
              )}
            </div>
          </Panel>
        </div>
      </div>
      <Hints
        extra={
          canAdd && joinLines[0] ? (
            <span>
              <Icon name="users" /> {joinLines[0]}
            </span>
          ) : undefined
        }
      />
      {picker !== null && (
        <ControlPicker
          current={picker === 'add' ? null : picker}
          used={shown}
          onClose={() => setPicker(null)}
          onPick={(id) => {
            if (picker === 'add') add(id);
            else
              update((l) => {
                // (a level of the player's own goes with them to their new controls; a side of the touch screen
                // taken or given up changes the other touch player's controls too: shareTouch)
                const players = l.players.map((p) => (p === picker ? id : p));
                return withControls(l, l.players, shareTouch(players, players.indexOf(id)));
              });
            setPicker(null);
          }}
        />
      )}
    </div>
  );
}
