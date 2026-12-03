// Online: games on the home network show up by themselves; create a game (its code, link and QR code), or join
// one with its code or link. Then the lobby: every machine brings its own players (joining as in a local game),
// says when it is ready, and the host chooses the rounds and starts. Built on src/net and src/menu/lobbyModel.ts
// as Boom Buds' Network Game screen is on its own.

import type { JSX } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { useMenu, type MenuContext } from './ctx.ts';
import { Hints, Panel, PixelText, Stepper, Toggle, TopBar } from './ui.tsx';
import { PlayerBug, PlayerCard, ControlPicker, useDeviceChanges, useJoinListener } from './players.tsx';
import { qrPicture } from './qr.ts';
import { NetSession, type JoinOutcome } from '../net/netSession.ts';
import { CODE_ALPHABET, normalizeRoomCode } from '../net/room.ts';
import { LanScanner, lanKeys, type LanGame } from '../net/lan.ts';
import { LobbyModel, savedName, saveName, LEVEL_MAX, ROUNDS_MAX, MAX_PLAYERS, type LocalPlayer, type ChatLine } from './lobbyModel.ts';
import type { NetStart } from '../net/netMatch.ts';
import { loadLineup, saveLineup } from '../input/lineup.ts';
import { playingNow, firstPlayer } from './local.tsx';
import { setHere } from '../input/sets.ts';
import type { StringKey } from './strings.ts';

/** What the online screens keep while the menus go and come back (a match in between). */
export interface OnlineState {
  net: NetSession | null;
  lobby: LobbyModel | null;
  /** the room code of a shared link (?join=CODE), once */
  link: string | null;
  /** a match starts: the page runs it */
  startNet: (lobby: LobbyModel, start: NetStart) => void;
}

const REASONS: Record<Exclude<JoinOutcome, 'ok'>, StringKey> = {
  'not-found': 'joinNotFound',
  full: 'joinFull',
  started: 'joinStarted',
  version: 'joinVersion',
  kicked: 'joinKicked',
  failed: 'joinFailed',
};

/** The code of a shared link (?join=CODE). */
export function linkCode(): string | null {
  try {
    return normalizeRoomCode(new URLSearchParams(location.search).get('join') ?? '');
  } catch {
    return null;
  }
}

/** The link that opens the game in a room. */
function roomLink(code: string): string {
  return `${location.origin}${location.pathname}?join=${code}`;
}

/** Six boxes for a room code; typing or pasting fills them, Enter joins. */
function CodeInput(props: { onSubmit: (code: string) => void }): JSX.Element {
  const [chars, setChars] = useState<string[]>(['', '', '', '', '', '']);
  const refs = useRef<(HTMLInputElement | null)[]>([]);
  const set = (from: number, text: string) => {
    const clean = [...text.toUpperCase()].filter((ch) => CODE_ALPHABET.includes(ch)).join('');
    if (!clean) return;
    const next = [...chars];
    let k = from;
    for (const ch of clean) {
      if (k > 5) break;
      next[k++] = ch;
    }
    setChars(next);
    refs.current[Math.min(k, 5)]?.focus();
    if (next.every(Boolean) && k > 5) props.onSubmit(next.join(''));
  };
  return (
    <div class="codebox" aria-label="room code">
      {chars.map((c, i) => (
        <input
          ref={(el) => {
            refs.current[i] = el;
          }}
          value={c}
          maxLength={6}
          autoCapitalize="characters"
          autoComplete="off"
          spellcheck={false}
          aria-label={`${i + 1}`}
          onInput={(e) => {
            const v = (e.target as HTMLInputElement).value;
            if (!v) {
              const next = [...chars];
              next[i] = '';
              setChars(next);
            } else set(i, v.slice(v.length > 1 && c ? 1 : 0));
          }}
          onPaste={(e) => {
            e.preventDefault();
            set(0, e.clipboardData?.getData('text') ?? '');
          }}
          onKeyDown={(e) => {
            if (e.key === 'Backspace' && !chars[i] && i > 0) {
              e.preventDefault();
              const next = [...chars];
              next[i - 1] = '';
              setChars(next);
              refs.current[i - 1]?.focus();
            } else if (e.key === 'Enter' && chars.every(Boolean)) {
              e.preventDefault();
              props.onSubmit(chars.join(''));
            }
          }}
        />
      ))}
    </div>
  );
}

/** This machine's players for the lobby: those of the last local line-up whose controls are here (else the first). */
function myStartPlayers(ctx: MenuContext): LocalPlayer[] {
  const l = loadLineup();
  let ids = playingNow(ctx, l.players);
  if (!ids.length) ids = [firstPlayer(ctx)];
  return ids.map((id) => ({ ctl: id, label: ctx.setName(ctx.prefs.find(id)), level: l.levels[id] ?? 1 }));
}

export function Online(): JSX.Element {
  const ctx = useMenu();
  if (ctx.online.lobby) return <Lobby model={ctx.online.lobby} />;
  return <Finder />;
}

function Finder(): JSX.Element {
  const ctx = useMenu();
  const { t, online: st, toast, sound } = ctx;
  const [name, setName] = useState(() => savedName(t('player', { n: 1 })));
  const [status, setStatus] = useState<'connecting' | 'ready' | 'offline'>(st.net ? 'ready' : 'connecting');
  const [games, setGames] = useState<LanGame[]>([]);
  const [busy, setBusy] = useState('');
  const opening = useRef<Promise<NetSession | null>>(Promise.resolve(st.net));

  const enter = (net: NetSession) => {
    st.lobby?.dispose();
    const lobby = new LobbyModel(net, myStartPlayers(ctx), {
      // the host's choice of the last game here (online or local)
      rules: { sameDraw: loadLineup().sameDraw },
      isAvailable: (id) => {
        const s = ctx.prefs.find(id);
        return !!s && setHere(s, ctx.keyboards, ctx.touchScreen);
      },
    });
    lobby.onStart = (start) => st.startNet(lobby, start);
    st.lobby = lobby;
    ctx.redraw();
  };

  const join = async (code: string) => {
    const c = normalizeRoomCode(code);
    if (!c) return toast(t('badCode'), true);
    if (busy) return;
    setBusy(`join ${c}`);
    const n = st.net ?? (await opening.current);
    if (!n) return setBusy('');
    n.setName(name.trim() || t('player', { n: 1 }));
    const r = await n.join(c);
    // (Back meanwhile: the session is closed, nothing to enter)
    if (st.net !== n) return;
    setBusy('');
    if (r === 'ok') {
      sound('ok');
      enter(n);
    } else {
      sound('no');
      toast(t(REASONS[r]), true);
    }
  };

  useEffect(() => {
    let live = true;
    let scanner: LanScanner | null = null;
    const ready = async (n: NetSession) => {
      const keys = await lanKeys(n.relay);
      if (!live || !keys.length) return;
      scanner = new LanScanner(n.relay, keys);
      scanner.onChange = () => setGames(scanner!.list());
    };
    if (st.net) void ready(st.net);
    else {
      opening.current = NetSession.connect(name).then(
        (n) => {
          if (!live) {
            n.close();
            return null;
          }
          st.net = n;
          setStatus('ready');
          void ready(n);
          if (st.link) {
            const c = st.link;
            st.link = null;
            void join(c);
          }
          return n;
        },
        () => {
          if (live) setStatus('offline');
          return null;
        },
      );
    }
    return () => {
      live = false;
      scanner?.stop();
    };
  }, [status === 'offline']);

  const create = async () => {
    if (busy) return;
    setBusy('create');
    try {
      const n = st.net ?? (await opening.current);
      if (!n) return;
      n.setName(name.trim() || t('player', { n: 1 }));
      await n.create();
      if (st.net !== n) return;
      sound('ok');
      enter(n);
    } catch {
      toast(t('createFailed'), true);
    } finally {
      setBusy('');
    }
  };

  const leave = () => {
    st.net?.close();
    st.net = null;
    ctx.back();
  };

  return (
    <div class="screen online">
      <TopBar title={t('onlineTitle')} onBack={leave} />
      <div class="body cols-2">
        <Panel title={t('homeGames')} scroll class="games-panel">
          {status === 'offline' ? (
            <div class="empty-note">
              {t('offline')}{' '}
              <button class="btn small" onClick={() => setStatus('connecting')}>
                {t('retry')}
              </button>
            </div>
          ) : status === 'connecting' ? (
            <div class="empty-note">
              <span class="spinner" /> {t('connecting')}
            </div>
          ) : games.length === 0 ? (
            <div class="empty-note">
              <span class="radar" /> {t('noHomeGames')}
            </div>
          ) : (
            <div class="gamelist">
              {games.map((gm) => (
                <div class="game-item">
                  <PlayerBug i={0} size={1.8} />
                  <div class="grow">
                    <b>{gm.host}</b>
                    <div class="small muted">
                      {gm.players}/{gm.max} · {ctx.game(36)} {gm.rounds}
                    </div>
                  </div>
                  <button class="btn primary small" disabled={!!busy} onClick={() => void join(gm.code)}>
                    {busy === `join ${gm.code}` ? t('joining') : t('join')}
                  </button>
                </div>
              ))}
            </div>
          )}
        </Panel>
        <div class="col">
          <Panel title={t('yourName')}>
            <input
              class="textin"
              value={name}
              maxLength={20}
              aria-label={t('yourName')}
              onInput={(e) => {
                const v = (e.target as HTMLInputElement).value;
                setName(v);
                saveName(v);
              }}
            />
          </Panel>
          <Panel title={t('createRoom')} colour="yellow">
            <button class="btn primary big" data-autofocus="" disabled={status === 'offline' || !!busy} onClick={() => void create()}>
              {busy === 'create' ? t('creating') : t('createRoom')}
            </button>
            <p class="small muted">{t('createHelp')}</p>
          </Panel>
          <Panel title={t('joinCode')}>
            <CodeInput onSubmit={(c) => void join(c)} />
            <div class="status">{busy.startsWith('join') ? t('joining') : ''}</div>
          </Panel>
        </div>
      </div>
      <Hints />
    </div>
  );
}

function ChatBox(props: { model: LobbyModel }): JSX.Element {
  const { t, game } = useMenu();
  const [text, setText] = useState('');
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    box.current?.scrollTo({ top: 1e9 });
  }, [props.model.chat.length]);
  const line = (l: ChatLine) => {
    if (l.kind === 'info') return `${l.name} · ${t(l.info === 'joined' ? 'chatJoined' : l.info === 'left' ? 'chatLeft' : 'chatRemoved')}`;
    if (l.kind === 'ask') {
      const r = l.change?.rules;
      if (r?.sameDraw !== undefined) return `${l.name} · ${t('sameDraw')} ${r.sameDraw ? '✓' : '✗'}?`;
      return `${l.name} · ${game(36)} ${r?.roundsToWin ?? ''}?`;
    }
    return `${l.name}: ${l.text}`;
  };
  return (
    <Panel title={t('chat')} class="chat">
      <div class="chatlog" ref={box}>
        {props.model.chat.map((l) => (
          <div class={`cl ${l.kind}`}>
            {line(l)}
            {l.kind === 'ask' && props.model.isHost && !l.done && (
              <button class="btn small" onClick={() => props.model.grant(l.id)}>
                {t('ok')}
              </button>
            )}
          </div>
        ))}
      </div>
      <input
        class="textin"
        value={text}
        maxLength={200}
        placeholder={t('say')}
        aria-label={t('say')}
        onInput={(e) => setText((e.target as HTMLInputElement).value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && text.trim()) {
            e.preventDefault();
            props.model.say(text);
            setText('');
          }
        }}
      />
    </Panel>
  );
}

function Lobby(props: { model: LobbyModel }): JSX.Element {
  const ctx = useMenu();
  const { t, game, toast, sound, online: st } = ctx;
  const { model } = props;
  const net = model.net;
  const [, redraw] = useState(0);
  const [picker, setPicker] = useState<string | 'add' | null>(null);
  const [qr] = useState(() => qrPicture(roomLink(net.code)));
  const leave = () => {
    st.lobby?.dispose();
    st.lobby = null;
    net.leaveRoom();
    ctx.redraw();
  };
  useEffect(() => {
    model.onChange = () => redraw((x) => x + 1);
    const timer = setInterval(() => {
      if (net.hostLost || net.kicked) {
        clearInterval(timer);
        toast(net.kicked ? t('joinKicked') : t('hostLeft'), true);
        leave();
      } else redraw((x) => x + 1);
    }, 1000);
    return () => {
      clearInterval(timer);
      model.onChange = () => {};
    };
  }, []);
  useDeviceChanges();
  const view = model.view;
  const mine = model.myPlayers;
  const myIds = mine.map((p) => p.ctl);
  const total = view.players.length + view.waiting.length;
  const canAdd = total < MAX_PLAYERS;
  const entry = (id: string, level = 1): LocalPlayer => ({ ctl: id, label: ctx.setName(ctx.prefs.find(id)), level });
  const setMine = (next: LocalPlayer[]) => model.setWanted([...next, ...model.absent]);
  useJoinListener(canAdd && picker === null, myIds, (id) => {
    if (model.myPlayers.some((p) => p.ctl === id)) return;
    setMine([...model.myPlayers, entry(id)]);
    sound('ok');
  });
  const start = () => {
    const why = model.check();
    if (why) {
      sound('no');
      return toast(why.why === 'players' ? t('needTwo') : t('notReadyYet', { list: why.names.join(', ') }), true);
    }
    st.startNet(model, model.start());
  };
  useEffect(() => {
    ctx.setStartAction(model.isHost ? start : null);
    return () => ctx.setStartAction(null);
  });
  const link = roomLink(net.code);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      toast(t('linkCopied'));
    } catch {
      toast(net.code);
    }
  };
  const hostName = net.memberName(net.hostId);
  return (
    <div class="screen online lobby">
      <TopBar
        title={t('onlineTitle')}
        onBack={leave}
        right={
          model.isHost ? (
            <button class="btn primary big" data-autofocus="" onClick={start}>
              {t('start')} <span class="chev">▶</span>
            </button>
          ) : (
            <Toggle label={model.ready ? t('ready') : t('notReady')} value={model.ready} onChange={(on) => model.setReady(on)} />
          )
        }
      />
      <div class="lobby-top">
        <div class="room panel frame-yellow">
          <span class="muted">{t('room')}</span>
          <span class="code-big">{net.code}</span>
          <button class="btn small" onClick={() => void copy()}>
            {t('copyLink')}
          </button>
        </div>
        {qr && (
          <div class="qr-box">
            <img class="qr" src={qr} alt={link} />
            <small>{t('scanToJoin')}</small>
          </div>
        )}
        <div class="machines">
          {view.machines.map((m) => (
            <span class="mchip">
              <span class={`dot ${m.ready ? '' : 'wait'}`} />
              {m.name}
              {m.id === net.myId ? ` (${t('you')})` : ''}
              {m.host ? ` · ${t('host')}` : ''}
              {m.id !== net.myId ? ` · ${Math.round(net.rtt(m.id))} ms` : ''}
            </span>
          ))}
        </div>
      </div>
      <div class="cards">
        {Array.from({ length: MAX_PLAYERS }, (_, i) => {
          const p = view.players[i];
          if (!p) {
            return i === view.players.length && canAdd ? (
              <div class="pcard empty join" key={`j${i}`}>
                <PlayerBug i={i} size={2.4} mood="laugh" />
                <PixelText text={t('joinTitle').toUpperCase()} tone="dim" size={1.2} />
                <button class="btn small" onClick={() => setPicker('add')}>
                  ＋ {t('addHere')}
                </button>
              </div>
            ) : (
              <div class="pcard empty" key={`e${i}`} aria-hidden="true">
                <PlayerBug i={i} size={2} />
              </div>
            );
          }
          const own = p.owner === net.myId;
          return (
            <PlayerCard
              index={i}
              set={own ? ctx.prefs.find(p.ctl) : null}
              name={p.name}
              note={own ? undefined : p.label}
              local={own}
              onPick={own ? () => setPicker(p.ctl) : undefined}
              onRemove={own && mine.length > 1 ? () => setMine(mine.filter((x) => x.ctl !== p.ctl)) : undefined}
            >
              {own || model.isHost ? (
                <Stepper
                  label={game(39)}
                  value={p.level}
                  pixel
                  options={Array.from({ length: LEVEL_MAX }, (_, k) => ({ value: k + 1, label: String(k + 1) }))}
                  onChange={(v) => (own ? model.setMyLevel(p.ctl, v) : model.setLevel(i, v))}
                />
              ) : (
                <div class="setting">
                  <label>{game(39)}</label>
                  <PixelText text={String(p.level)} tone="gold" size={1.25} />
                </div>
              )}
            </PlayerCard>
          );
        })}
      </div>
      {!mine.length && <div class="note">{t('watching')}</div>}
      <div class="body cols-2 lobby-bottom">
        <Panel title={view.players.length === 1 ? game(29) : `${view.players.length} ${game(30).replace(/^\d+\s*/, '')}`}>
          <Stepper
            label={game(36)}
            help={model.isHost ? t('roundsHelp') : t('hostDecides', { name: hostName })}
            value={view.rules.roundsToWin}
            pixel
            options={Array.from({ length: ROUNDS_MAX }, (_, k) => ({ value: k + 1, label: String(k + 1) }))}
            onChange={(v) => (model.isHost ? model.setRules({ ...view.rules, roundsToWin: v }) : model.ask({ rules: { roundsToWin: v } }))}
          />
          <Toggle
            label={t('sameDraw')}
            help={model.isHost ? t('sameDrawHelp') : t('hostDecides', { name: hostName })}
            value={view.rules.sameDraw}
            onChange={(on) => {
              if (!model.isHost) return model.ask({ rules: { sameDraw: on } });
              model.setRules({ ...view.rules, sameDraw: on });
              // remembered with the local line-up, for the next game here or online
              saveLineup({ ...loadLineup(), sameDraw: on });
            }}
          />
          {!model.isHost && <div class="small muted">{t('waitingHost', { name: hostName })}</div>}
        </Panel>
        <ChatBox model={model} />
      </div>
      <Hints />
      {picker !== null && (
        <ControlPicker
          current={picker === 'add' ? null : picker}
          used={myIds}
          onClose={() => setPicker(null)}
          onPick={(id) => {
            setMine(picker === 'add' ? [...mine, entry(id)] : mine.map((p) => (p.ctl === picker ? entry(id, p.level) : p)));
            setPicker(null);
          }}
        />
      )}
    </div>
  );
}
