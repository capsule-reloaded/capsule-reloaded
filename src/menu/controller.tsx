// Drawings of the controllers in use: a gamepad with the buttons of each move in their colour (named as that
// gamepad names them: A B X Y, ✕ ○ □ △, or Nintendo's B A Y X), lit while held; the TV remote; the legend.

import type { JSX } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { useMenu } from './ctx.ts';
import { connectedPads, padFamily, padOf, TV_REMOTE } from '../input/gamepads.ts';

type Role = 'move' | 'ccw' | 'cw' | 'pause';

/** Button roles of the standard mapping (src/input/gamepads.ts). */
const ROLE: Record<number, Role> = { 0: 'ccw', 2: 'ccw', 4: 'ccw', 6: 'ccw', 1: 'cw', 3: 'cw', 5: 'cw', 7: 'cw', 8: 'pause', 9: 'pause', 12: 'move', 13: 'move', 14: 'move', 15: 'move' };

/** Face buttons by place (standard mapping: 0 bottom, 1 right, 2 left, 3 top) as each family prints them. */
const FACES: Record<string, string[]> = {
  xbox: ['A', 'B', 'X', 'Y'],
  generic: ['A', 'B', 'X', 'Y'],
  playstation: ['✕', '○', '□', '△'],
  nintendo: ['B', 'A', 'Y', 'X'],
};

/** The buttons held on the gamepad of set `id`, read every display frame. */
function useHeld(id: string): { buttons: boolean[]; axes: number[] } {
  const [state, setState] = useState<{ buttons: boolean[]; axes: number[] }>({ buttons: [], axes: [] });
  useEffect(() => {
    let raf = 0;
    let last = '';
    const loop = () => {
      raf = requestAnimationFrame(loop);
      const gp = padOf(id);
      const buttons = gp ? gp.buttons.map((b) => b.pressed) : [];
      const axes = gp ? gp.axes.map((a) => Math.round(a * 4) / 4) : [];
      const key = buttons.map((b) => (b ? 1 : 0)).join('') + axes.join(',');
      if (key !== last) {
        last = key;
        setState({ buttons, axes });
      }
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [id]);
  return state;
}

export function Legend(props: { remote?: boolean }): JSX.Element {
  const { t } = useMenu();
  const items: [Role, string][] = props.remote
    ? [['move', t('move')], ['ccw', `${t('ccw')} · OK`], ['cw', `${t('cw')} · ▲`], ['pause', `${t('pause')} · ↩`]]
    : [['move', `${t('move')} · ${t('down')}`], ['ccw', t('ccw')], ['cw', t('cw')], ['pause', t('pause')]];
  return (
    <div class="legend">
      {items.map(([r, label]) => (
        <span class={`lg ${r}`}>
          <i />
          {label}
        </span>
      ))}
    </div>
  );
}

/** A gamepad of the standard mapping, its parts coloured by what they do, lit while held. */
export function GamepadArt(props: { id: string; name: string }): JSX.Element {
  const { buttons, axes } = useHeld(props.id);
  const faces = FACES[padFamily(props.name)] ?? FACES.generic;
  const cls = (n: number) => `part ${ROLE[n] ?? 'off'} ${buttons[n] ? 'held' : ''}`;
  const sx = (axes[0] ?? 0) * 5;
  const sy = (axes[1] ?? 0) * 5;
  const face = (n: number, x: number, y: number) => (
    <g>
      <circle class={cls(n)} cx={x} cy={y} r="11" />
      <text class="face" x={x} y={y + 4.5} text-anchor="middle">
        {faces[n]}
      </text>
    </g>
  );
  return (
    <svg class="pad-svg" viewBox="0 0 240 150" role="img" aria-label={props.name}>
      <path class="shell" d="M40 38C16 38 6 62 12 96c5 27 17 42 35 38 16-4 27-14 51-16h44c24 2 35 12 51 16 18 4 30-11 35-38 6-34-4-58-28-58-24 0-44 10-80 10S64 38 40 38Z" />
      <rect class={cls(6)} x="42" y="6" width="34" height="13" rx="6" />
      <rect class={cls(7)} x="164" y="6" width="34" height="13" rx="6" />
      <rect class={cls(4)} x="38" y="22" width="42" height="14" rx="7" />
      <rect class={cls(5)} x="160" y="22" width="42" height="14" rx="7" />
      <circle class="well" cx="64" cy="70" r="20" />
      <circle class={`part move ${Math.abs(sx) + Math.abs(sy) > 2 ? 'held' : ''}`} cx={64 + sx} cy={70 + sy} r="13" />
      <circle class="well dim" cx="146" cy="100" r="20" />
      <circle class="part off" cx="146" cy="100" r="13" />
      <g transform="translate(-6 -6)">
        <rect class={cls(12)} x="110" y="76" width="12" height="13" rx="2" />
        <rect class={cls(13)} x="110" y="99" width="12" height="13" rx="2" />
        <rect class={cls(14)} x="98" y="88" width="13" height="12" rx="2" />
        <rect class={cls(15)} x="121" y="88" width="13" height="12" rx="2" />
      </g>
      <circle class={cls(8)} cx="94" cy="54" r="5" />
      <circle class={cls(9)} cx="116" cy="54" r="5" />
      {face(3, 182, 56)}
      {face(2, 164, 74)}
      {face(1, 200, 74)}
      {face(0, 182, 92)}
    </svg>
  );
}

/** The TV remote: arrows move, OK turns anticlockwise, Up clockwise, Back pauses. */
export function RemoteArt(props: { id: string }): JSX.Element {
  const { buttons } = useHeld(props.id);
  const h = (n: number) => (buttons[n] ? 'held' : '');
  return (
    <svg class="pad-svg remote" viewBox="0 0 120 220" role="img" aria-label={TV_REMOTE}>
      <rect class="shell" x="22" y="6" width="76" height="208" rx="34" />
      <circle class="well" cx="60" cy="74" r="40" />
      <path class={`part cw ${h(12)}`} d="M60 40l10 14H50Z" />
      <path class={`part move ${h(13)}`} d="M60 108l10-14H50Z" />
      <path class={`part move ${h(14)}`} d="M26 74l14-10v20Z" />
      <path class={`part move ${h(15)}`} d="M94 74l-14-10v20Z" />
      <circle class={`part ccw ${h(0)}`} cx="60" cy="74" r="19" />
      <text class="face" x="60" y="79" text-anchor="middle">
        OK
      </text>
      <circle class={`part pause ${h(1) || h(9)}`} cx="38" cy="140" r="13" />
      <text class="face small" x="38" y="144" text-anchor="middle">
        ↩
      </text>
      <circle class="part off" cx="82" cy="140" r="13" />
    </svg>
  );
}

/** Every gamepad connected now (they appear once a button of theirs was pressed). */
export function usePads(): Gamepad[] {
  const [, redraw] = useState(0);
  useEffect(() => {
    const bump = () => redraw((x) => x + 1);
    window.addEventListener('gamepadconnected', bump);
    window.addEventListener('gamepaddisconnected', bump);
    const timer = setInterval(bump, 1500);
    return () => {
      window.removeEventListener('gamepadconnected', bump);
      window.removeEventListener('gamepaddisconnected', bump);
      clearInterval(timer);
    };
  }, []);
  return connectedPads();
}
