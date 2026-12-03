// A memento of an object graph: what every reachable object holds, field by field, kept so that the same objects
// can be given those values back later. Used for the snapshots of a running game (rollback for network play,
// src/game/modern.ts): the game's objects stay where they are (nothing is rebuilt, every reference held elsewhere
// stays valid); restoring writes the saved values back into them. Objects made after the save are simply no
// longer referenced once the fields that pointed to them have their old values back.
//
// What is copied: own enumerable fields of objects (class instances and plain objects), the elements of arrays,
// the content of typed arrays, the entries of maps; an object with `[MEMENTO_SAVE]` saves and loads itself (the
// particle emitter: 500 particles packed in one array; sprites and their animations). What is not: objects in the
// `skip` sets and their
// content (pictures, sounds, texts: what never changes during a game, or what is drawn whole before it is read),
// functions, frozen objects (they cannot change).

type Typed = Uint8Array | Int8Array | Uint16Array | Int16Array | Uint32Array | Int32Array | Float32Array | Float64Array | Uint8ClampedArray;

/**
 * An object that saves and loads itself, with methods under these two keys (on its prototype, or its own):
 * `[MEMENTO_SAVE](old, visit)` returns what it needs (it may reuse `old`, what an earlier save returned, or
 * undefined) and calls `visit` for each object it refers to that must be saved too; `[MEMENTO_LOAD](data)` puts it
 * back.
 */
export const MEMENTO_SAVE: unique symbol = Symbol('mementoSave');
export const MEMENTO_LOAD: unique symbol = Symbol('mementoLoad');

export interface SelfMemento {
  [MEMENTO_SAVE](old: unknown, visit: (o: unknown) => void): unknown;
  [MEMENTO_LOAD](data: unknown): void;
}

/** One object as it was: its fields (keys and values), its elements, or its content. */
interface Entry {
  o: object;
  /** 0 object fields, 1 array elements, 2 typed array content, 3 map entries, 4 its own (`[MEMENTO_SAVE]`) */
  kind: number;
  keys: string[] | null;
  values: unknown[] | Typed | unknown;
}

export interface Memento {
  readonly entries: Entry[];
}

export interface MementoRules {
  /** objects that are not saved (nor anything only reachable through them); references to them are kept as they are */
  skip: Set<object>;
  /** more such objects, for this save only (a few) */
  alsoSkip?: readonly object[];
  /** classes whose instances are not saved */
  skipClasses?: readonly (abstract new (...args: never[]) => object)[];
}

function isSkipped(o: object, rules: MementoRules): boolean {
  if (rules.skip.has(o)) return true;
  const also = rules.alsoSkip;
  if (also) for (let i = 0; i < also.length; i++) if (also[i] === o) return true;
  const classes = rules.skipClasses;
  if (classes) for (const c of classes) if (o instanceof c) return true;
  return false;
}

/**
 * Everything reachable from `roots`, as it is now. `recycle`: a memento nobody needs any more, whose copies of typed
 * arrays (the big part) are reused where the same array has the same length: no new memory for them.
 */
export function saveMemento(roots: readonly object[], rules: MementoRules, recycle?: Memento): Memento {
  let reuse: Map<object, unknown> | null = null;
  if (recycle) {
    reuse = new Map();
    for (const e of recycle.entries) if (e.kind === 2 || e.kind === 4) reuse.set(e.o, e.values);
  }
  const entries: Entry[] = [];
  const seen = new Set<object>();
  const stack: object[] = [];
  for (let i = roots.length - 1; i >= 0; i--) stack.push(roots[i]);
  const visit = (v: unknown): void => {
    if (v !== null && typeof v === 'object' && !seen.has(v)) stack.push(v);
  };
  while (stack.length > 0) {
    const o = stack.pop()!;
    if (seen.has(o)) continue;
    seen.add(o);
    if (isSkipped(o, rules) || Object.isFrozen(o)) continue;
    if (ArrayBuffer.isView(o)) {
      if (o instanceof DataView) continue;
      const t = o as Typed;
      const old = reuse?.get(o) as Typed | undefined;
      let copy: Typed;
      if (old && old.length === t.length && old.constructor === t.constructor) {
        (old as Uint8Array).set(t as Uint8Array);
        copy = old;
      } else copy = t.slice();
      entries.push({ o, kind: 2, keys: null, values: copy });
      continue;
    }
    const self = o as Partial<SelfMemento>;
    if (self[MEMENTO_SAVE]) {
      entries.push({ o, kind: 4, keys: null, values: self[MEMENTO_SAVE](reuse?.get(o), visit) });
      continue;
    }
    if (Array.isArray(o)) {
      const values = o.slice();
      entries.push({ o, kind: 1, keys: null, values });
      for (let i = values.length - 1; i >= 0; i--) {
        const v = values[i];
        if (v !== null && typeof v === 'object' && !seen.has(v)) stack.push(v);
      }
      continue;
    }
    if (o instanceof Map) {
      const values: unknown[] = [];
      for (const [k, v] of o) {
        values.push(k, v);
        if (k !== null && typeof k === 'object' && !seen.has(k)) stack.push(k);
        if (v !== null && typeof v === 'object' && !seen.has(v)) stack.push(v);
      }
      entries.push({ o, kind: 3, keys: null, values });
      continue;
    }
    const keys = Object.keys(o);
    const values = new Array<unknown>(keys.length);
    const rec = o as Record<string, unknown>;
    for (let i = 0; i < keys.length; i++) values[i] = rec[keys[i]];
    entries.push({ o, kind: 0, keys, values });
    for (let i = values.length - 1; i >= 0; i--) {
      const v = values[i];
      if (v !== null && typeof v === 'object' && !seen.has(v)) stack.push(v);
    }
  }
  return { entries };
}

/** Give every object of `m` back the values it had when `m` was made. */
export function loadMemento(m: Memento): void {
  for (const e of m.entries) {
    switch (e.kind) {
      case 0: {
        const rec = e.o as Record<string, unknown>;
        const keys = e.keys!;
        const values = e.values as unknown[];
        for (let i = 0; i < keys.length; i++) rec[keys[i]] = values[i];
        break;
      }
      case 1: {
        const a = e.o as unknown[];
        const values = e.values as unknown[];
        a.length = values.length;
        for (let i = 0; i < values.length; i++) a[i] = values[i];
        break;
      }
      case 2:
        (e.o as Uint8Array).set(e.values as Uint8Array);
        break;
      case 3: {
        const map = e.o as Map<unknown, unknown>;
        const values = e.values as unknown[];
        map.clear();
        for (let i = 0; i < values.length; i += 2) map.set(values[i], values[i + 1]);
        break;
      }
      default:
        (e.o as SelfMemento)[MEMENTO_LOAD](e.values);
        break;
    }
  }
}

/**
 * Where two mementos differ (tests): '' when they hold the same objects with the same values, otherwise the first
 * difference. Fields named in `ignore` are not compared.
 */
export function mementoDifference(a: Memento, b: Memento, ignore: ReadonlySet<string> = new Set()): string {
  const A = a.entries;
  const B = b.entries;
  const same = (x: unknown, y: unknown): boolean => x === y || (typeof x === 'number' && typeof y === 'number' && Number.isNaN(x) && Number.isNaN(y));
  const n = Math.min(A.length, B.length);
  for (let i = 0; i < n; i++) {
    const x = A[i];
    const y = B[i];
    const name = `${x.o.constructor?.name ?? 'object'} #${i}`;
    if (x.o !== y.o || x.kind !== y.kind) return `entry ${i}: another object (${name} / ${y.o.constructor?.name ?? 'object'})`;
    if (x.kind === 4) {
      if (!sameDeep(x.values, y.values)) return `${name}: its own save differs`;
      continue;
    }
    const xv = x.values as ArrayLike<unknown>;
    const yv = y.values as ArrayLike<unknown>;
    if (xv.length !== yv.length) return `${name}: ${xv.length} values / ${yv.length}`;
    if (x.kind === 0) {
      const kx = x.keys!;
      const ky = y.keys!;
      for (let k = 0; k < kx.length; k++) {
        if (kx[k] !== ky[k]) return `${name}: field ${kx[k]} / ${ky[k]}`;
        if (!same(xv[k], yv[k]) && !ignore.has(kx[k])) return `${name}.${kx[k]}: ${String(xv[k])} / ${String(yv[k])}`;
      }
    } else {
      for (let k = 0; k < xv.length; k++) if (!same(xv[k], yv[k])) return `${name}[${k}]: ${String(xv[k])} / ${String(yv[k])}`;
    }
  }
  if (A.length !== B.length) return `${A.length} objects / ${B.length}`;
  return '';
}

/** Two saves of an object's own (`[MEMENTO_SAVE]`): plain objects, arrays and typed arrays compared by content, the rest by identity. */
function sameDeep(x: unknown, y: unknown): boolean {
  if (x === y || (typeof x === 'number' && typeof y === 'number' && Number.isNaN(x) && Number.isNaN(y))) return true;
  if (x === null || y === null || typeof x !== 'object' || typeof y !== 'object') return false;
  if ((Array.isArray(x) && Array.isArray(y)) || (ArrayBuffer.isView(x) && ArrayBuffer.isView(y))) {
    const a = x as ArrayLike<unknown>;
    const b = y as ArrayLike<unknown>;
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (!sameDeep(a[i], b[i])) return false;
    return true;
  }
  if (x.constructor === Object && y.constructor === Object) {
    const kx = Object.keys(x);
    if (kx.length !== Object.keys(y).length) return false;
    for (const k of kx) if (!sameDeep((x as Record<string, unknown>)[k], (y as Record<string, unknown>)[k])) return false;
    return true;
  }
  return false;
}

/** Bytes a memento holds in typed arrays (to report what a snapshot costs). */
export function mementoBytes(m: Memento): number {
  let n = 0;
  for (const e of m.entries) if (ArrayBuffer.isView(e.values)) n += (e.values as Typed).byteLength;
  return n;
}
