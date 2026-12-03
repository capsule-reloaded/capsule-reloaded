// Building blocks of the modern menus: texts in the game's font, the bugs, settings with steps, switches, dialogs,
// the hints at the bottom of the screen.

import type { ComponentChildren, JSX } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import { useMenu, type DeviceKind } from './ctx.ts';
import { BUG_IDLE, BUG_LAUGH, type Tone } from './art.ts';

/** A setting being changed: Enter (gamepad A) on it starts that, then Left / Right change it (src/menu/nav.ts). */
export function changing(e: Event): boolean {
  return (e.currentTarget as HTMLElement).dataset.editing !== undefined;
}

/**
 * A text written with the game's own font (its letters, enlarged without blur), `size` em tall; in the menus'
 * own font when the game's font lacks a character of it (a name typed by a player, a word of another script).
 */
export function PixelText(props: { text: string; tone?: Tone; size?: number; class?: string }): JSX.Element {
  const { art } = useMenu();
  const size = props.size ?? 1.6;
  const tone = props.tone ?? 'blue';
  // (typographic apostrophes: the font has the plain one)
  const text = props.text.replace(/[‘’]/g, "'");
  if (!art.canWrite(text)) {
    return (
      <span class={`ptext-alt tone-${tone} ${props.class ?? ''}`} style={{ fontSize: `${size * 0.82}em` }}>
        {text}
      </span>
    );
  }
  const p = art.text(text, tone);
  // the font's cells are 14 pixels tall: one em of `size` is that much
  return <img class={`ptext ${props.class ?? ''}`} src={p.url} alt={props.text} draggable={false} style={{ height: `${(size * p.h) / 14}em` }} />;
}

/**
 * A title in the menus' display font (Lilita One, src/menu/fonts): a gradient of the tone, a dark outline and a soft
 * shadow. The outline is a copy behind the text (`aria-hidden`), so that the gradient stays clean on every browser.
 */
export function Title(props: { text: string; tone?: Tone; size?: number; class?: string }): JSX.Element {
  const tone = props.tone ?? 'gold';
  return (
    <span class={`title-text tone-${tone} ${props.class ?? ''}`} style={{ fontSize: `${props.size ?? 1.6}em` }}>
      <span class="tt-back" aria-hidden="true">
        {props.text}
      </span>
      <span class="tt-front">{props.text}</span>
    </span>
  );
}

/** One of the game's bugs, alive: `colour` 0 red, 1 yellow, 2 blue; `mood` idle or laughing. */
export function Bug(props: { colour: number; size?: number; mood?: 'idle' | 'laugh'; class?: string; tint?: string }): JSX.Element {
  const { art } = useMenu();
  const frames = props.mood === 'laugh' ? BUG_LAUGH : [...BUG_IDLE, ...BUG_IDLE.slice(1, -1).reverse()];
  const url = art.strip(art.bugs[props.colour], 40, 40, frames);
  const size = props.size ?? 2.4;
  return (
    <span
      class={`bug ${props.mood === 'laugh' ? 'laugh' : ''} ${props.class ?? ''}`}
      aria-hidden="true"
      style={{
        width: `${size}em`,
        height: `${size}em`,
        backgroundImage: `url(${url})`,
        backgroundSize: `${frames.length * 100}% 100%`,
        ['--frames' as string]: frames.length,
        filter: props.tint,
      }}
    />
  );
}

/** A setting with Left / Right steps (keyboard, gamepad, or the arrow buttons). */
export function Stepper<T>(props: {
  label: ComponentChildren;
  value: T;
  options: { value: T; label: string }[];
  onChange?: (v: T) => void;
  wrap?: boolean;
  help?: string;
  pixel?: boolean;
}): JSX.Element {
  const { options, value, onChange } = props;
  const { sound } = useMenu();
  const i = Math.max(0, options.findIndex((o) => o.value === value));
  const step = (d: number) => {
    if (!onChange) return;
    let n = i + d;
    if (props.wrap) n = (n + options.length) % options.length;
    else n = Math.max(0, Math.min(options.length - 1, n));
    if (n !== i) {
      sound('move');
      onChange(options[n].value);
    } else sound('no');
  };
  const label = options[i]?.label ?? '?';
  return (
    <div class="setting">
      <label>
        {props.label}
        {props.help && <small>{props.help}</small>}
      </label>
      <div
        class="stepper"
        tabIndex={onChange ? 0 : -1}
        data-edit={onChange ? '' : undefined}
        aria-label={typeof props.label === 'string' ? `${props.label}: ${label}` : label}
        onKeyDown={(e) => {
          if (!changing(e)) return;
          if (e.key === 'ArrowLeft') {
            e.preventDefault();
            step(-1);
          } else if (e.key === 'ArrowRight') {
            e.preventDefault();
            step(1);
          }
        }}
      >
        {onChange && (
          <button tabIndex={-1} class="arrow" onClick={() => step(-1)} aria-label="-">
            ◀
          </button>
        )}
        <span class="val">{props.pixel ? <PixelText text={label} tone="gold" size={1.25} /> : label}</span>
        {onChange && (
          <button tabIndex={-1} class="arrow" onClick={() => step(1)} aria-label="+">
            ▶
          </button>
        )}
      </div>
    </div>
  );
}

export function Toggle(props: { label: string; value: boolean; onChange: (v: boolean) => void; help?: string; class?: string }): JSX.Element {
  return (
    <div class="setting">
      <label>
        {props.label}
        {props.help && <small>{props.help}</small>}
      </label>
      <button class={`toggle ${props.class ?? ''} ${props.value ? 'on' : ''}`} role="switch" aria-checked={props.value} aria-label={props.label} onClick={() => props.onChange(!props.value)} />
    </div>
  );
}

/**
 * A panel of the menus: a card of their own, or (`framed`) in the frame of the original's panels, kept for the
 * moments the game's own look adds to (results, dialogs). `colour`: blue, yellow or red, as the game's.
 */
export function Panel(props: { colour?: 'blue' | 'yellow' | 'red'; title?: string; class?: string; children: ComponentChildren; scroll?: boolean; framed?: boolean }): JSX.Element {
  return (
    <section class={`panel frame-${props.colour ?? 'blue'} ${props.framed ? 'framed' : ''} ${props.scroll ? 'scroll' : ''} ${props.class ?? ''}`}>
      {props.title && (
        <h2>
          <Title text={props.title} size={1.15} />
        </h2>
      )}
      {props.children}
    </section>
  );
}

/** The bar at the top of a screen: Back, the title in the game's font, and the screen's main action. */
export function TopBar(props: { title: string; right?: ComponentChildren; onBack?: () => void }): JSX.Element {
  const { back, t, setBackAction } = useMenu();
  // every way back (Escape, B, the remote's Back) does what this button does
  useEffect(() => {
    const f = props.onBack ?? null;
    setBackAction(f);
    // (only its own: the bar of the next screen may have set its action already, the order of effects between two
    // screens is not fixed; clearing it then made Back leave the online screen without closing the session)
    return () => {
      if (f) setBackAction(null, f);
    };
  });
  return (
    <div class="topbar">
      <button class="btn back" onClick={props.onBack ?? back}>
        <span class="chev">◀</span> {t('back')}
      </button>
      <h1>
        <Title text={props.title} size={1.75} />
      </h1>
      <div class="topright">{props.right}</div>
    </div>
  );
}

/** A dialog over the screen; Escape (B, Back) closes it. */
export function Modal(props: { title: string; children: ComponentChildren; onClose?: () => void; wide?: boolean }): JSX.Element {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    const el = ref.current;
    const all = el ? [...el.querySelectorAll<HTMLElement>('button:not([disabled]), [tabindex="0"], input:not([disabled])')] : [];
    const first = el?.querySelector<HTMLElement>('[data-autofocus]:not([disabled])') ?? all.find((e) => !e.matches('.modal-x')) ?? all[0];
    first?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && props.onClose) {
        e.preventDefault();
        e.stopPropagation();
        props.onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      prev?.focus?.();
    };
  }, []);
  return (
    <div
      class="modal-wrap"
      onClick={(e) => {
        if (e.target === e.currentTarget) props.onClose?.();
      }}
    >
      <div class={`panel framed frame-yellow modal ${props.wide ? 'wide' : ''}`} ref={ref} role="dialog" aria-label={props.title}>
        <h2>
          <Title text={props.title} size={1.15} />
          {props.onClose && (
            <button class="btn icon ghost modal-x" onClick={props.onClose} aria-label="close">
              ✕
            </button>
          )}
        </h2>
        {props.children}
      </div>
    </div>
  );
}

export function Toast(props: { text: string; bad?: boolean }): JSX.Element {
  return (
    <div class={`toast ${props.bad ? 'bad' : ''}`} role="status">
      {props.text}
    </div>
  );
}

/** A button of the controller in use, as its owner knows it (A on a gamepad, OK on a remote, Enter on a keyboard). */
export function ButtonGlyph(props: { which: 'ok' | 'back' | 'start'; device: DeviceKind }): JSX.Element {
  const { which, device } = props;
  if (device === 'pad') {
    const label = which === 'ok' ? 'A' : which === 'back' ? 'B' : '≡';
    return <span class={`glyph pad ${which}`}>{label}</span>;
  }
  if (device === 'remote') return <span class={`glyph remote ${which}`}>{which === 'ok' ? 'OK' : which === 'back' ? '↩' : '▶'}</span>;
  return <span class="glyph key">{which === 'ok' ? 'Enter' : which === 'back' ? 'Esc' : 'Enter'}</span>;
}

/** The hints at the bottom: what OK and Back do, with the buttons of the controller in use. */
export function Hints(props: { extra?: ComponentChildren }): JSX.Element | null {
  const { t, device } = useMenu();
  if (device === 'touch') return null;
  return (
    <div class="hints" aria-hidden="true">
      {props.extra}
      <span>
        <ButtonGlyph which="ok" device={device} /> {t('select')}
      </span>
      <span>
        <ButtonGlyph which="back" device={device} /> {t('back')}
      </span>
    </div>
  );
}
