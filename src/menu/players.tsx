// Pieces of a line-up, for the Local Game screen and the online lobby: a player's card with a live test of their
// buttons, the choice of controls, the recording of a keyboard set, and joining by pressing a key or holding a
// gamepad button (as in Boom Buds).

import type { JSX } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { useMenu, PLAYER_BUGS, PLAYER_COLOURS, type MenuContext } from './ctx.ts';
import { Bug, Modal, Title } from './ui.tsx';
import { Icon } from './icons.tsx';
import { JOIN_HOLD_MS, type PadJoin } from './nav.ts';
import { ACTIONS, availableSets, keyLabel, setsClash, type ControlSet } from '../input/sets.ts';
import { connectedPads, padFamily, padSetId, rebind, TV_REMOTE } from '../input/gamepads.ts';
import { PAD_CCW, PAD_CW, PAD_DOWN, PAD_LEFT, PAD_RIGHT } from '../input/bits.ts';
import type { StringKey } from './strings.ts';

export function setIcon(s: ControlSet | null): JSX.Element {
  if (!s) return <Icon name="users" />;
  if (s.kind === 'keys') return <Icon name="keyboard" />;
  if (s.kind === 'touch') return <Icon name="touch" />;
  if (s.kind === 'cpu') return <Icon name="bot" />;
  if (s.padName === TV_REMOTE) return <Icon name="remote" />;
  return <Icon name="pad" />;
}

/** The five buttons of a set as its player knows them: left, drop, right, turn left, turn right. */
export function setCaps(s: ControlSet): string[] {
  if (s.kind === 'keys') {
    const k = s.keys!.map((c) => keyLabel(c).replace(/^Num /, ''));
    return [k[0], k[2], k[1], k[3], k[4]];
  }
  if (s.kind === 'touch') return ['◀', '▼', '▶', '↺', '↻'];
  if (s.padName === TV_REMOTE) return ['◀', '▼', '▶', 'OK', '▲'];
  const faces = padFamily(s.padName ?? '') === 'playstation' ? ['✕', '○'] : padFamily(s.padName ?? '') === 'nintendo' ? ['B', 'A'] : ['A', 'B'];
  return ['◀', '▼', '▶', faces[0], faces[1]];
}

const CAP_BITS = [PAD_LEFT, PAD_DOWN, PAD_RIGHT, PAD_CCW, PAD_CW];

/**
 * The keys or buttons of a set as key caps, in the order they are used (move, then the two turns, marked ↺ ↻);
 * `bits`: what is held now, lit.
 */
export function SetKeys(props: { set: ControlSet; bits?: number }): JSX.Element {
  const caps = setCaps(props.set);
  const bits = props.bits ?? 0;
  return (
    <div class="pc-keys" aria-hidden="true">
      {caps.map((c, i) => (
        <span class={`cap ${i >= 3 ? 'turn' : ''}`}>
          <kbd class={bits & CAP_BITS[i] ? 'lit' : ''}>{c}</kbd>
          {i >= 3 && <i>{i === 3 ? '↺' : '↻'}</i>}
        </span>
      ))}
    </div>
  );
}

/** The bug of player `i`, in their colour (the fourth is the blue bug turned green). */
export function PlayerBug(props: { i: number; size?: number; mood?: 'idle' | 'laugh' }): JSX.Element {
  return <Bug colour={PLAYER_BUGS[props.i]} size={props.size} mood={props.mood} tint={props.i === 3 ? 'hue-rotate(-95deg) saturate(1.3)' : undefined} />;
}

/**
 * The live test of a player's buttons: what they hold lights up, and a capsule on a little track moves, drops
 * and turns as theirs will in the game.
 */
export function ButtonTest(props: { set: ControlSet | null }): JSX.Element {
  const { art, reader, t } = useMenu() as MenuContext;
  const [bits, setBits] = useState(0);
  const [pos, setPos] = useState({ x: 2, turn: 0, drop: 0 });
  const prev = useRef(0);
  useEffect(() => {
    let raf = 0;
    const loop = () => {
      raf = requestAnimationFrame(loop);
      const b = props.set ? reader.liveBits(props.set) : 0;
      const edge = b & ~prev.current;
      prev.current = b;
      if (b !== bits) setBits(b);
      if (edge) {
        setPos((p) => ({
          x: Math.max(0, Math.min(4, p.x + (edge & PAD_LEFT ? -1 : 0) + (edge & PAD_RIGHT ? 1 : 0))),
          turn: p.turn + (edge & PAD_CW ? 1 : 0) - (edge & PAD_CCW ? 1 : 0),
          drop: p.drop + (edge & PAD_DOWN ? 1 : 0),
        }));
      }
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [props.set?.id, bits]);
  return (
    <div class="btest" aria-label={t('tryButtons')}>
      <div class="track">
        <img
          key={pos.drop}
          class="tcap drop"
          src={art.capsule(3)}
          alt=""
          draggable={false}
          style={{ left: `${pos.x * 20 + 10}%`, transform: `translate(-50%, -50%) rotate(${pos.turn * 90}deg)` }}
        />
      </div>
      {props.set && <SetKeys set={props.set} bits={bits} />}
    </div>
  );
}

/** A bot's place on its card (where a person's card tests their buttons): its face and its difficulty, as pips. */
function BotFace(props: { difficulty: number }): JSX.Element {
  return (
    <div class="bot-face" aria-hidden="true">
      <Icon name="bot" class="ico bot-ico" />
      <span class="pips">
        {[0, 1, 2, 3].map((k) => (
          <i class={k <= props.difficulty ? 'on' : ''} />
        ))}
      </span>
    </div>
  );
}

/** A player of the line-up. A card is one stop of the navigation; Enter goes into it (src/menu/nav.ts). */
export function PlayerCard(props: {
  index: number;
  set: ControlSet | null;
  name?: string;
  note?: string;
  children?: JSX.Element | (JSX.Element | null | false)[] | null | false;
  onPick?: () => void;
  onRemove?: () => void;
  local?: boolean;
}): JSX.Element {
  const ctx = useMenu();
  const { t } = ctx;
  const name = props.name ?? t('player', { n: props.index + 1 });
  const interactive = !!(props.onPick || props.onRemove || props.children);
  return (
    <div
      class="pcard"
      style={{ ['--pc' as string]: PLAYER_COLOURS[props.index] }}
      {...(interactive ? { tabIndex: 0, 'data-group': '', role: 'group' } : {})}
      aria-label={`${name}: ${ctx.setName(props.set)}`}
    >
      <div class="pc-head">
        <PlayerBug i={props.index} size={2.6} />
        <div class="pc-name">
          <Title text={name} tone="white" size={1.3} wrap class="pc-title" />
          <span class="pc-dev">
            {setIcon(props.set)}
            {props.note ?? ctx.setName(props.set)}
          </span>
        </div>
        {props.onRemove && (
          <button class="btn icon ghost pc-x" onClick={props.onRemove} aria-label={`${t('remove')} ${name}`}>
            ✕
          </button>
        )}
      </div>
      {props.set?.kind === 'cpu' ? (
        <BotFace difficulty={props.set.cpu ?? 0} />
      ) : props.local !== false ? (
        <ButtonTest set={props.set} />
      ) : (
        props.set && <SetKeys set={props.set} />
      )}
      {/* (what is the player's own first, the start level last: level with the other cards' levels) */}
      <div class="pc-body">
        {props.onPick && (
          <button class="btn small ghost pc-pick" onClick={props.onPick}>
            {setIcon(props.set)} {t('chooseControls')}
          </button>
        )}
        {props.children}
      </div>
    </div>
  );
}

/** Choose the controls of a player (sets used by others are shown, not chosen); a new keyboard set on the spot. */
export function ControlPicker(props: { current: string | null; used: string[]; onPick: (id: string) => void; onClose: () => void }): JSX.Element {
  const ctx = useMenu();
  const { t, prefs } = ctx;
  const [capture, setCapture] = useState(false);
  const used = props.used.filter((id) => id !== props.current).map((id) => prefs.find(id)).filter((s): s is ControlSet => !!s);
  // another player has touch buttons: the screen is shared, and its two sides are offered (the side taken moves a
  // player who had the whole screen to the other one: shareTouch, by whoever is told the choice)
  const sets = availableSets(prefs, ctx.keyboards, ctx.touchScreen, used.some((u) => u.kind === 'touch'));
  if (capture) {
    return (
      <KeyCapture
        onDone={(set) => {
          prefs.put(set);
          props.onPick(set.id);
        }}
        onClose={() => setCapture(false)}
      />
    );
  }
  return (
    <Modal title={t('chooseControls')} onClose={props.onClose} wide>
      <div class="picklist">
        {sets.map((s) => {
          const clash = used.find((u) => setsClash(u, s) && !(s.side && u.kind === 'touch' && !u.side));
          return (
            <button class={`pick ${s.id === props.current ? 'on' : ''}`} disabled={!!clash} data-autofocus={s.id === props.current ? '' : undefined} onClick={() => props.onPick(s.id)}>
              {setIcon(s)}
              <b>{ctx.setName(s)}</b>
              {clash ? <span class="muted">{t('inUse')}</span> : <SetKeys set={s} />}
            </button>
          );
        })}
        {ctx.keyboards && (
          <button class="pick dashed" onClick={() => setCapture(true)}>
            <Icon name="keyboard" />
            <b>＋ {t('newSet')}</b>
          </button>
        )}
        {!connectedPads().length && <div class="small muted">{t('noPads')}</div>}
      </div>
    </Modal>
  );
}

const ACTION_KEYS: StringKey[] = ['left', 'right', 'down', 'ccw', 'cw', 'up'];

/** What a key cap shows: the key's label, a number pad key as its digit marked "num". */
export function KeyCap(props: { code: string }): JSX.Element {
  const l = keyLabel(props.code);
  if (l.startsWith('Num ')) {
    return (
      <>
        {l.slice(4)}
        <sub>num</sub>
      </>
    );
  }
  return <>{l}</>;
}

/** The six keys of a keyboard set, laid out as they are used: the arrows' cross and the two turn keys. */
export function KeyCluster(props: { keys: (string | undefined)[]; lit?: Set<string>; ask?: number }): JSX.Element {
  const { t } = useMenu();
  const cap = (i: number, cls: string) => {
    const k = props.keys[i];
    const state = props.ask === i ? 'ask' : k && props.lit?.has(k) ? 'lit' : '';
    return (
      <div class={`key ${cls}`}>
        <kbd class={state}>{k ? <KeyCap code={k} /> : '?'}</kbd>
        <small>{t(ACTION_KEYS[i])}</small>
      </div>
    );
  };
  return (
    <div class="cluster">
      <div class="kcross">
        {cap(5, 'up')}
        {cap(0, 'left')}
        {cap(2, 'down')}
        {cap(1, 'right')}
      </div>
      <div class="kturns">
        {cap(3, 'ccw')}
        {cap(4, 'cw')}
      </div>
    </div>
  );
}

/** Record a keyboard set: the key of each action in turn (`initial`: change that set). */
export function KeyCapture(props: { initial?: ControlSet; onDone: (s: ControlSet) => void; onClose: () => void }): JSX.Element {
  const ctx = useMenu();
  const { t, sound, prefs } = ctx;
  const [keys, setKeys] = useState<string[]>([]);
  const [warn, setWarn] = useState('');
  const keysRef = useRef<string[]>([]);
  keysRef.current = keys;
  const done = keys.length >= ACTIONS.length;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (keysRef.current.length >= ACTIONS.length || !e.isTrusted) return;
      e.preventDefault();
      e.stopPropagation();
      if (e.repeat) return;
      if (e.code === 'Escape') return props.onClose();
      if (!e.code || e.code.startsWith('Meta') || e.code === 'Enter' || e.code === 'Tab') return;
      const k = keysRef.current;
      if (k.includes(e.code)) {
        setWarn(t('keyTwice', { key: keyLabel(e.code), action: t(ACTION_KEYS[k.indexOf(e.code)]) }));
        sound('no');
        return;
      }
      const other = prefs.keySets().find((s) => s.id !== props.initial?.id && s.keys!.includes(e.code));
      setWarn(other ? t('keyShared', { key: keyLabel(e.code), set: ctx.setName(other) }) : '');
      sound('move');
      setKeys([...k, e.code]);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);
  const title = props.initial ? `${t('changeKeys')}: ${ctx.setName(props.initial)}` : t('newSet');
  return (
    <Modal title={title} onClose={props.onClose}>
      <div class="capture-ask">{done ? t('allSet') : t('pressKeyFor', { action: t(ACTION_KEYS[keys.length]) })}</div>
      <KeyCluster keys={keys} ask={done ? undefined : keys.length} />
      <div class="status">{warn || (done ? '' : t('escCancels'))}</div>
      <div class="row">
        <button
          class="btn ghost"
          onClick={() => {
            setKeys([]);
            setWarn('');
          }}
          disabled={!keys.length}
        >
          {t('startOver')}
        </button>
        <span class="grow" />
        <button
          class="btn primary"
          disabled={!done}
          data-autofocus=""
          onClick={() => props.onDone({ id: props.initial?.id ?? `kb-${Date.now().toString(36)}`, name: props.initial?.name ?? '', kind: 'keys', keys, builtin: props.initial?.builtin })}
        >
          {t('save')}
        </button>
      </div>
    </Modal>
  );
}

/** Render again when gamepads come and go. */
export function useDeviceChanges(): void {
  const [, redraw] = useState(0);
  useEffect(() => {
    const bump = () => redraw((x) => x + 1);
    window.addEventListener('gamepadconnected', bump);
    window.addEventListener('gamepaddisconnected', bump);
    return () => {
      window.removeEventListener('gamepadconnected', bump);
      window.removeEventListener('gamepaddisconnected', bump);
    };
  }, []);
}

/** Keys that work the menus and never join anybody. */
const MENU_KEYS = ['Enter', 'NumpadEnter', 'Escape', 'Tab', 'Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Backspace'];

/**
 * Joining: a key of a free keyboard set (any of its keys that is not a menu key: `,` or `.` for the arrow keys)
 * adds a player with it at once; holding a button of a gamepad that does not play yet (OK on the remote) adds
 * one with it, while a short press stays a menu press.
 */
export function useJoinListener(enabled: boolean, used: string[], onJoin: (id: string) => void): void {
  const ctx = useMenu();
  const { prefs, setJoinHook, t } = ctx;
  const usedRef = useRef(used);
  usedRef.current = used;
  const cb = useRef(onJoin);
  cb.current = onJoin;
  useEffect(() => {
    if (!enabled) return;
    const free = (s: ControlSet) => !usedRef.current.some((u) => {
      const x = prefs.find(u);
      return x ? setsClash(x, s) : u === s.id;
    });
    const onKey = (e: KeyboardEvent) => {
      const tgt = e.target as HTMLElement | null;
      if (e.repeat || tgt instanceof HTMLInputElement || !ctx.keyboards && !e.isTrusted) return;
      if (MENU_KEYS.includes(e.code) || MENU_KEYS.includes(e.key)) return;
      const set = prefs.setForKey(e.code);
      if (!set || !free(set)) return;
      e.preventDefault();
      e.stopPropagation();
      cb.current(set.id);
    };
    window.addEventListener('keydown', onKey, true);
    setJoinHook({
      candidate(gp, button) {
        if (button >= 12 && button !== 16) return null;
        if (button === 16) return null;
        // a player's own controller back under another place in the list takes that player back, not a new one
        if (rebind(usedRef.current, gp)) return null;
        const id = padSetId(gp);
        const set = prefs.find(id)!;
        if (!free(set)) return null;
        if (gp.id === TV_REMOTE && button !== 0) return null;
        const label = ctx.setName(set);
        const j: PadJoin = { id, label, hold: JOIN_HOLD_MS, hint: `${t('joinTitle')} · ${label}` };
        return j;
      },
      join: (j) => {
        const set = prefs.find(j.id);
        if (set && free(set)) cb.current(j.id);
      },
    });
    return () => {
      window.removeEventListener('keydown', onKey, true);
      setJoinHook(null);
    };
  }, [enabled]);
}
