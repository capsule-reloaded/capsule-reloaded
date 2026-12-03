// Controls: the gamepads and the TV remote drawn with what each button does, lit as they are pressed; the
// keyboard sets drawn with the player's own keyboard letters, to try, change, reset or add. On a TV the gamepads
// come first, and the keyboard sets once a keyboard has been used.

import type { JSX } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { useMenu } from './ctx.ts';
import { Hints, Panel, TopBar } from './ui.tsx';
import { KeyCapture, KeyCluster } from './players.tsx';
import { GamepadArt, Legend, RemoteArt, usePads } from './controller.tsx';
import { padSetId, TV_REMOTE } from '../input/gamepads.ts';
import { isTvApp, loadKeyboardLayout, padSetName, type ControlSet } from '../input/sets.ts';

export function Controls(): JSX.Element {
  const ctx = useMenu();
  const { t, prefs, toast } = ctx;
  const [, redraw] = useState(0);
  const [edit, setEdit] = useState<ControlSet | 'new' | null>(null);
  const [lit, setLit] = useState<Set<string>>(new Set());
  const pads = usePads();
  useEffect(() => {
    void loadKeyboardLayout().then(() => redraw((x) => x + 1));
    const down = (e: KeyboardEvent) => setLit((s) => new Set(s).add(e.code));
    const up = (e: KeyboardEvent) =>
      setLit((s) => {
        const n = new Set(s);
        n.delete(e.code);
        return n;
      });
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
    };
  }, []);

  const devices = (
    <Panel title={t('gamepads')} class="pads-panel">
      <div class="hint-line">{pads.length ? t('padsLight') : ''}</div>
      <div class="sets">
        {pads.map((gp) => {
          const id = padSetId(gp);
          const remote = gp.id === TV_REMOTE;
          return (
            <div class="set-card pad" tabIndex={0} role="group" aria-label={remote ? t('remote') : padSetName(prefs.find(id)!)}>
              <b>{remote ? t('remote') : padSetName(prefs.find(id)!)}</b>
              {remote ? <RemoteArt id={id} /> : <GamepadArt id={id} name={gp.id} />}
              <Legend remote={remote} />
            </div>
          );
        })}
        {!pads.length && (
          <div class="set-card pad empty" tabIndex={0}>
            <GamepadArt id="" name="" />
            <span class="muted">{t('noPads')}</span>
          </div>
        )}
      </div>
      {ctx.touchScreen && <div class="small muted">{t('touchNote')}</div>}
    </Panel>
  );

  const keyboard = (
    <Panel title={t('keyboardSets')} class="keys-panel">
      <div class="hint-line">
        {t('keysLight')} · {t('shareKeyboard')}
      </div>
      <div class="sets">
        {prefs.keySets().map((s) => (
          <div class="set-card" tabIndex={0} data-group="" role="group" aria-label={ctx.setName(s)}>
            <div class="row">
              <b class="grow">{ctx.setName(s)}</b>
            </div>
            <KeyCluster keys={s.keys!} lit={lit} />
            <div class="row">
              <button class="btn small" data-autofocus="" onClick={() => setEdit(s)}>
                {t('changeKeys')}
              </button>
              {s.builtin ? (
                <button
                  class="btn small ghost"
                  onClick={() => {
                    prefs.reset(s.id);
                    redraw((x) => x + 1);
                    toast(t('resetKeys'));
                  }}
                >
                  ↺ {t('resetKeys')}
                </button>
              ) : (
                <button
                  class="btn small ghost danger"
                  onClick={() => {
                    prefs.remove(s.id);
                    redraw((x) => x + 1);
                  }}
                >
                  ✕ {t('deleteSet')}
                </button>
              )}
            </div>
          </div>
        ))}
      </div>
    </Panel>
  );

  return (
    <div class="screen controls">
      <TopBar
        title={t('controls')}
        right={
          ctx.keyboards ? (
            <button class="btn" onClick={() => setEdit('new')}>
              ＋ {t('newSet')}
            </button>
          ) : undefined
        }
      />
      <div class="body flow">
        {isTvApp() || !ctx.keyboards ? (
          <>
            {devices}
            {ctx.keyboards && keyboard}
          </>
        ) : (
          <>
            {keyboard}
            {devices}
          </>
        )}
      </div>
      <Hints />
      {edit && (
        <KeyCapture
          initial={edit === 'new' ? undefined : edit}
          onClose={() => setEdit(null)}
          onDone={(s) => {
            prefs.put(s);
            setEdit(null);
            redraw((x) => x + 1);
            toast(t('saved', { name: ctx.setName(s) }));
          }}
        />
      )}
    </div>
  );
}
