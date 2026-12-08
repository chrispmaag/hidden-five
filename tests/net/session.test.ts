import { afterEach, describe, expect, it } from 'vitest';
import { decideAI } from '../../src/engine/ai';
import { createGame } from '../../src/engine/game';
import { makeRng } from '../../src/engine/rng';
import { projectView } from '../../src/engine/view';
import type { GameSession, PlayerView, SessionStatus } from '../../src/engine/types';
import { createMemoryListener, createMemoryPair, withHeartbeat, type Transport } from '../../src/net/transport';
import type { NetMessage } from '../../src/net/protocol';
import {
  CODE_ALPHABET,
  hostOnline,
  hostWithListener,
  isValidCode,
  joinOnline,
  joinWithTransport,
  normalizeCode,
  randomCode,
  startVsAI,
} from '../../src/net/session';

const flush = (ms = 0): Promise<void> => new Promise((r) => setTimeout(r, ms));

/** Keeps the latest view a session has pushed. */
function track(session: GameSession): { view: () => PlayerView | null; statuses: SessionStatus[] } {
  let latest: PlayerView | null = null;
  const statuses: SessionStatus[] = [];
  session.subscribe((v) => (latest = v));
  session.onStatus((s) => statuses.push(s));
  return { view: () => latest, statuses };
}

async function waitFor(cond: () => boolean, timeoutMs = 5000): Promise<void> {
  const start = Date.now();
  while (!cond()) {
    if (Date.now() - start > timeoutMs) throw new Error('waitFor timed out');
    await flush(1);
  }
}

/** First seed whose game starts with `player` (createGame is deterministic). */
function seedStartingWith(player: 0 | 1): number {
  for (let seed = 1; ; seed++) if (createGame({ seed, names: ['a', 'b'] }).current === player) return seed;
}

const disposers: (() => void)[] = [];
afterEach(() => {
  while (disposers.length) disposers.pop()!();
});

async function setupOnline(seed: number): Promise<{
  hostSession: GameSession;
  guestSession: GameSession;
  guestInbox: NetMessage[];
  listener: ReturnType<typeof createMemoryListener>;
}> {
  const listener = createMemoryListener();
  const hostSession = hostWithListener(listener, { name: 'Hosty', seed });
  disposers.push(() => hostSession.dispose());
  const guestEnd = listener.connect();
  const guestInbox: NetMessage[] = [];
  guestEnd.onMessage((m) => guestInbox.push(m));
  const guestSession = await joinWithTransport(guestEnd, { name: 'Guesty' });
  disposers.push(() => guestSession.dispose());
  return { hostSession, guestSession, guestInbox, listener };
}

describe('codes', () => {
  it('generates 5-char codes from the unambiguous alphabet', () => {
    for (let i = 0; i < 100; i++) {
      const c = randomCode();
      expect(c).toHaveLength(5);
      expect(isValidCode(c)).toBe(true);
    }
    for (const ch of 'IL01O') expect(CODE_ALPHABET).not.toContain(ch);
    expect(normalizeCode(' ab-cd e')).toBe('ABCDE');
    expect(isValidCode('ABCD')).toBe(false);
    expect(isValidCode('ABCD0')).toBe(false);
  });
});

describe('online host + guest over the in-memory transport', () => {
  it('starts in waiting, connects on hello and plays a full game to the end', async () => {
    const listener = createMemoryListener();
    const hostSession = hostWithListener(listener, { name: 'Hosty', seed: 123 });
    disposers.push(() => hostSession.dispose());
    const host = track(hostSession);
    expect(host.statuses).toEqual(['waiting']);
    expect(host.view()).toBeNull();
    expect(hostSession.debugState!()).toBeNull();
    expect(await hostSession.act({ type: 'reveal', color: 0 })).toMatchObject({ ok: false, code: 'NETWORK' });

    const guestSession = await joinWithTransport(listener.connect(), { name: 'Guesty' });
    disposers.push(() => guestSession.dispose());
    const guest = track(guestSession);
    await flush();
    expect(hostSession.me).toBe(0);
    expect(guestSession.me).toBe(1);
    expect(host.statuses).toEqual(['waiting', 'connected']);
    expect(guest.statuses).toEqual(['connected']);
    expect(guestSession.debugState).toBeUndefined();

    const state0 = hostSession.debugState!()!;
    expect(state0.players.map((p) => p.name)).toEqual(['Hosty', 'Guesty']);
    expect(host.view()!.opponents[0].name).toBe('Guesty');
    expect(guest.view()).toEqual(projectView(state0, 1));

    // Both seats play with the hard AI through their sessions.
    const rands = [makeRng(1), makeRng(2)];
    const sessions = [hostSession, guestSession];
    const views = [host.view, guest.view];
    for (let step = 0; step < 400 && hostSession.debugState!()!.phase !== 'over'; step++) {
      let acted = false;
      for (const p of [0, 1] as const) {
        const intent = decideAI(views[p]()!, 'hard', rands[p]);
        if (!intent) continue;
        const res = await sessions[p].act(intent);
        expect(res).toEqual({ ok: true });
        acted = true;
        await flush();
        break;
      }
      expect(acted).toBe(true);
    }
    const end = hostSession.debugState!()!;
    expect(end.phase).toBe('over');
    expect(end.winner).not.toBeNull();
    await flush();
    expect(guest.view()).toEqual(projectView(end, 1));
    expect(guest.view()!.finalStands).toEqual(end.players.map((p) => p.stand));
  });

  it('views reach the guest before the ack of the action', async () => {
    const { hostSession, guestSession } = await setupOnline(seedStartingWith(1));
    const order: string[] = [];
    guestSession.subscribe((v) => order.push(`view:${v.phase}`));
    order.length = 0;
    const res = await guestSession.act({ type: 'reveal', color: 2 });
    order.push('ack');
    expect(res).toEqual({ ok: true });
    expect(order).toEqual(['view:clue', 'ack']);
    expect(hostSession.debugState!()!.phase).toBe('clue');
  });

  it('a guest cannot act for the host seat', async () => {
    const seed = seedStartingWith(0);
    const listener = createMemoryListener();
    const hostSession = hostWithListener(listener, { name: 'H', seed });
    disposers.push(() => hostSession.dispose());
    const raw = listener.connect();
    disposers.push(() => raw.close());
    const inbox: NetMessage[] = [];
    raw.onMessage((m) => inbox.push(m));
    raw.send({ t: 'hello', name: 'Mallory' });
    await flush();
    expect(inbox[0]).toEqual({ t: 'welcome', me: 1 });
    const before = JSON.stringify(hostSession.debugState!());

    // Smuggle a player id in both the envelope and the intent: it is ignored.
    raw.send({ t: 'act', id: 7, intent: { type: 'reveal', color: 0, player: 0 }, player: 0 } as unknown as NetMessage);
    // Malformed intents are refused without touching the game.
    raw.send({ t: 'act', id: 8, intent: { type: 'teleport' } } as unknown as NetMessage);
    raw.send({ t: 'act', id: 9, intent: null } as unknown as NetMessage);
    await flush();
    const acks = inbox.filter((m) => m.t === 'ack');
    expect(acks).toEqual([
      { t: 'ack', id: 7, result: expect.objectContaining({ ok: false, code: 'NOT_YOUR_TURN' }) },
      { t: 'ack', id: 8, result: expect.objectContaining({ ok: false, code: 'NETWORK' }) },
      { t: 'ack', id: 9, result: expect.objectContaining({ ok: false, code: 'NETWORK' }) },
    ]);
    expect(JSON.stringify(hostSession.debugState!())).toBe(before);

    // The host itself can still act on its turn.
    expect(await hostSession.act({ type: 'reveal', color: 0 })).toEqual({ ok: true });
  });

  it('acts sent before hello are refused', async () => {
    const listener = createMemoryListener();
    const hostSession = hostWithListener(listener, { name: 'H', seed: 1 });
    disposers.push(() => hostSession.dispose());
    const raw = listener.connect();
    disposers.push(() => raw.close());
    const inbox: NetMessage[] = [];
    raw.onMessage((m) => inbox.push(m));
    raw.send({ t: 'act', id: 1, intent: { type: 'reveal', color: 0 } });
    await flush();
    expect(inbox).toEqual([{ t: 'ack', id: 1, result: expect.objectContaining({ ok: false, code: 'NETWORK' }) }]);
    expect(hostSession.debugState!()).toBeNull();
  });

  it('views sent to the guest never contain the guest’s own numbers', async () => {
    const { hostSession, guestSession, guestInbox } = await setupOnline(77);
    const guest = track(guestSession);
    const host = track(hostSession);
    const rands = [makeRng(3), makeRng(4)];
    for (let step = 0; step < 400 && hostSession.debugState!()!.phase !== 'over'; step++) {
      const [s, v, r] = host.view()!.current === 0 ? [hostSession, host.view()!, rands[0]] : [guestSession, guest.view()!, rands[1]];
      // Only the current seat moves (hard AI), so the game runs long and produces many views.
      const intent = decideAI(v, 'hard', r);
      if (!intent) break;
      await s.act(intent);
      await flush();
    }
    const stand = hostSession.debugState!()!.players[1].stand;
    const views = guestInbox.filter((m): m is Extract<NetMessage, { t: 'view' }> => m.t === 'view').map((m) => m.view);
    expect(views.length).toBeGreaterThan(10);
    for (const v of views) {
      if (v.phase === 'over') continue;
      expect(v.finalStands).toBeUndefined();
      expect(v.opponents.map((o) => o.id)).toEqual([0]);
      const tiles = [...v.pool, ...v.myClues.map((c) => c.tile), ...v.opponents.flatMap((o) => [...o.stand, ...o.clues.map((c) => c.tile)])];
      for (const n of stand) expect(tiles).not.toContain(n);
      expect(JSON.stringify(v)).not.toContain(JSON.stringify(stand));
      expect(Object.keys(v)).not.toContain('supply');
    }
    // No other message type carries game state.
    expect(new Set(guestInbox.map((m) => m.t))).toEqual(new Set(['welcome', 'view', 'ack']));
  });

  it('rejects a second guest, reports disconnects, and lets the seat be reclaimed', async () => {
    const { hostSession, guestSession, listener } = await setupOnline(5);
    const host = track(hostSession);

    await expect(joinWithTransport(listener.connect(), { name: 'Intruder' })).rejects.toThrow(/two players/);
    expect(host.statuses).toEqual(['connected']);

    const guestStatuses: SessionStatus[] = [];
    guestSession.onStatus((s) => guestStatuses.push(s));
    guestSession.dispose();
    await flush();
    expect(host.statuses).toEqual(['connected', 'disconnected']);
    expect(guestStatuses).toEqual(['connected', 'disconnected']);
    expect(await guestSession.act({ type: 'reveal', color: 0 })).toMatchObject({ ok: false, code: 'NETWORK' });

    const turnBefore = hostSession.debugState!()!.turn;
    const again = await joinWithTransport(listener.connect(), { name: 'Guesty again' });
    disposers.push(() => again.dispose());
    const v = track(again);
    await flush();
    expect(host.statuses).toEqual(['connected', 'disconnected', 'connected']);
    expect(again.me).toBe(1);
    // Same game continues (names are fixed at game start).
    expect(v.view()!.turn).toBe(turnBefore);
    expect(v.view()!.myName).toBe('Guesty');
  });

  it('pending and later acts resolve with NETWORK once the host goes away', async () => {
    const { hostSession, guestSession } = await setupOnline(9);
    const statuses: SessionStatus[] = [];
    guestSession.onStatus((s) => statuses.push(s));
    hostSession.dispose();
    await flush();
    expect(statuses).toEqual(['connected', 'disconnected']);
    expect(await guestSession.act({ type: 'reveal', color: 1 })).toMatchObject({ ok: false, code: 'NETWORK' });
    expect(await hostSession.act({ type: 'reveal', color: 1 })).toMatchObject({ ok: false, code: 'NETWORK' });
  });

  it('subscribe fires immediately with the latest view', async () => {
    const { hostSession, guestSession } = await setupOnline(10);
    const seen: PlayerView[] = [];
    guestSession.subscribe((v) => seen.push(v));
    expect(seen).toHaveLength(1);
    const hostSeen: PlayerView[] = [];
    const unsub = hostSession.subscribe((v) => hostSeen.push(v));
    expect(hostSeen).toHaveLength(1);
    unsub();
  });
});

describe('startVsAI', () => {
  it('reaches a finished, valid game with aiDelayMs 0', async () => {
    const session = startVsAI({ level: 'hard', seed: 31, name: 'Me', aiDelayMs: 0 });
    disposers.push(() => session.dispose());
    const t = track(session);
    expect(session.me).toBe(0);
    expect(t.statuses).toEqual(['connected']);
    const s0 = session.debugState!()!;
    expect(s0.players.map((p) => p.name)).toEqual(['Me', 'Hard AI']);
    expect(t.view()).toEqual(projectView(s0, 0));

    const rand = makeRng(99);
    await waitFor(() => {
      const v = t.view()!;
      if (v.phase === 'over') return true;
      const intent = decideAI(v, 'easy', rand);
      if (intent) void session.act(intent).then((r) => expect(r).toEqual({ ok: true }));
      return false;
    }, 10000);
    // Let any in-flight AI timer settle.
    await flush(5);
    const end = session.debugState!()!;
    expect(end.phase).toBe('over');
    expect(end.winner).not.toBeNull();
    expect(t.view()).toEqual(projectView(end, 0));
  });

  it('AI moves on its own turn and then waits for the human', async () => {
    const seed = seedStartingWith(1);
    const session = startVsAI({ level: 'easy', seed, aiDelayMs: 0 });
    disposers.push(() => session.dispose());
    const t = track(session);
    expect(t.view()!.current).toBe(1);
    expect(await session.act({ type: 'reveal', color: 0 })).toMatchObject({ ok: false, code: 'NOT_YOUR_TURN' });
    await waitFor(() => t.view()!.current === 0);
    const v = t.view()!;
    expect(v.turn).toBe(2);
    expect(v.opponents[0].clues).toHaveLength(1);
    await flush(20);
    expect(session.debugState!()!.turn).toBe(2);
  });

  it('is reproducible from the seed (deal and AI moves)', async () => {
    const run = async (): Promise<string> => {
      const session = startVsAI({ level: 'hard', seed: seedStartingWith(1), aiDelayMs: 0 });
      const t = track(session);
      await waitFor(() => t.view()!.current === 0);
      const s = JSON.stringify(session.debugState!());
      session.dispose();
      return s;
    };
    expect(await run()).toBe(await run());
  });

  it('dispose stops the AI', async () => {
    const session = startVsAI({ level: 'hard', seed: seedStartingWith(1), aiDelayMs: 0 });
    session.dispose();
    await flush(20);
    expect(session.debugState!()!.turn).toBe(1);
    expect(session.debugState!()!.log).toEqual([]);
    expect(await session.act({ type: 'reveal', color: 0 })).toMatchObject({ ok: false, code: 'NETWORK' });
  });
});

describe('transports', () => {
  it('memory pair delivers in order, buffers until subscribed, and closes both ends', async () => {
    const [a, b] = createMemoryPair();
    a.send({ t: 'hello', name: 'x' });
    a.send({ t: 'act', id: 1, intent: { type: 'reveal', color: 0 } });
    await flush();
    const got: NetMessage[] = [];
    b.onMessage((m) => got.push(m));
    expect(got.map((m) => m.t)).toEqual(['hello', 'act']);
    let closed = 0;
    b.onClose(() => closed++);
    a.close();
    await flush();
    expect(a.closed && b.closed).toBe(true);
    expect(closed).toBe(1);
  });

  it('heartbeat closes a silent link and swallows pings', async () => {
    const [a, b] = createMemoryPair();
    const hb = withHeartbeat(a, { intervalMs: 5, timeoutMs: 40 });
    const fromHb: NetMessage[] = [];
    b.onMessage((m) => fromHb.push(m));
    let closed = false;
    hb.onClose(() => (closed = true));
    await waitFor(() => closed, 2000);
    expect(fromHb.some((m) => m.t === 'ping')).toBe(true);
    expect(b.closed).toBe(true);
  });

  it('heartbeat keeps a responsive link open and passes real messages through', async () => {
    const [a, b] = createMemoryPair();
    const ha = withHeartbeat(a, { intervalMs: 5, timeoutMs: 40 });
    const hb = withHeartbeat(b, { intervalMs: 5, timeoutMs: 40 });
    const got: NetMessage[] = [];
    hb.onMessage((m) => got.push(m));
    ha.send({ t: 'hello', name: 'n' });
    await flush(100);
    expect(ha.closed || hb.closed).toBe(false);
    expect(got).toEqual([{ t: 'hello', name: 'n' }]);
    ha.close();
    await flush();
    expect(hb.closed).toBe(true);
  });
});

describe('BroadcastChannel sessions', () => {
  it('hostOnline + joinOnline over broadcast connect and play a move', async () => {
    const { code, session: hostSession } = await hostOnline({ name: 'Bea', kind: 'broadcast', seed: seedStartingWith(1) });
    disposers.push(() => hostSession.dispose());
    expect(isValidCode(code)).toBe(true);
    const host = track(hostSession);
    expect(host.statuses).toEqual(['waiting']);

    const guestSession = await joinOnline({ code: code.toLowerCase(), name: 'Gus', kind: 'broadcast' });
    disposers.push(() => guestSession.dispose());
    const guest = track(guestSession);
    await waitFor(() => guest.view() !== null);
    expect(guestSession.me).toBe(1);
    expect(host.statuses).toEqual(['waiting', 'connected']);
    expect(guest.view()!.opponents[0].name).toBe('Bea');
    expect(await guestSession.act({ type: 'reveal', color: 3 })).toEqual({ ok: true });
    await waitFor(() => host.view()!.phase === 'clue');

    guestSession.dispose();
    await waitFor(() => host.statuses.at(-1) === 'disconnected');
  });

  it('joinOnline rejects an invalid code', async () => {
    await expect(joinOnline({ code: 'NOPE', name: 'x', kind: 'broadcast' })).rejects.toThrow(/valid table code/);
  });

  it('a guest that never finds a host times out', async () => {
    const { broadcastConnect } = await import('../../src/net/broadcast');
    const t: Transport = broadcastConnect('ZZZZZ');
    await expect(joinWithTransport(t, { name: 'x', joinTimeoutMs: 100 })).rejects.toThrow(/Timed out/);
    expect(t.closed).toBe(true);
  });
});
