import { afterEach, describe, expect, it } from 'vitest';
import { decideAI } from '../../src/engine/ai';
import { createGame } from '../../src/engine/game';
import { makeRng } from '../../src/engine/rng';
import { projectView } from '../../src/engine/view';
import { MAX_NAME_LENGTH, type GameSession, type PlayerView, type SessionStatus, type TableSeat } from '../../src/engine/types';
import { createMemoryListener, createMemoryPair, withHeartbeat, type MemoryEnd, type Transport } from '../../src/net/transport';
import type { NetMessage } from '../../src/net/protocol';
import { cleanName, uniqueNames } from '../../src/net/host';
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

interface Tracked {
  session: GameSession;
  view: () => PlayerView | null;
  seats: () => TableSeat[] | null;
  statuses: SessionStatus[];
}

/** Keeps the latest view / seats / status history a session has pushed. */
function track(session: GameSession): Tracked {
  let latest: PlayerView | null = null;
  let seats: TableSeat[] | null = null;
  const statuses: SessionStatus[] = [];
  session.subscribe((v) => (latest = v));
  session.onSeats((s) => (seats = s));
  session.onStatus((s) => statuses.push(s));
  return { session, view: () => latest, seats: () => seats, statuses };
}

async function waitFor(cond: () => boolean, timeoutMs = 5000): Promise<void> {
  const start = Date.now();
  while (!cond()) {
    if (Date.now() - start > timeoutMs) throw new Error('waitFor timed out');
    await flush(1);
  }
}

/** First seed whose game with `n` players starts with `player` (createGame is deterministic). */
function seedStartingWith(player: number, n = 2): number {
  const names = Array.from({ length: n }, (_, i) => `p${i}`);
  for (let seed = 1; ; seed++) if (createGame({ seed, names }).current === player) return seed;
}

const disposers: (() => void)[] = [];
afterEach(() => {
  while (disposers.length) disposers.pop()!();
});

interface Table {
  listener: ReturnType<typeof createMemoryListener>;
  host: Tracked;
  guests: Tracked[];
  /** Every message each guest received, in order. */
  inboxes: NetMessage[][];
  join(name: string): Promise<Tracked>;
}

async function openTable(seed: number | undefined, guestNames: string[], hostName = 'Hosty'): Promise<Table> {
  const listener = createMemoryListener();
  const hostSession = hostWithListener(listener, { name: hostName, seed });
  disposers.push(() => hostSession.dispose());
  const table: Table = {
    listener,
    host: track(hostSession),
    guests: [],
    inboxes: [],
    async join(name: string) {
      const end = listener.connect();
      const inbox: NetMessage[] = [];
      end.onMessage((m) => inbox.push(m));
      const session = await joinWithTransport(end, { name });
      disposers.push(() => session.dispose());
      const t = track(session);
      table.guests.push(t);
      table.inboxes.push(inbox);
      return t;
    },
  };
  for (const name of guestNames) await table.join(name);
  await flush();
  return table;
}

/** Drives every session with the AI (off-turn players first) until the host's game is over. */
async function playToEnd(players: Tracked[], level: 'easy' | 'hard' = 'hard'): Promise<void> {
  const host = players[0].session;
  const rands = players.map((_, i) => makeRng(i + 11));
  for (let step = 0; step < 2000 && host.debugState!()!.phase !== 'over'; step++) {
    const current = host.debugState!()!.current;
    const order = [...players.keys()].sort((a, b) => Number(players[a].view()!.me === current) - Number(players[b].view()!.me === current));
    let acted = false;
    for (const i of order) {
      const intent = decideAI(players[i].view()!, level, rands[i]);
      if (!intent) continue;
      expect(await players[i].session.act(intent)).toEqual({ ok: true });
      acted = true;
      break;
    }
    expect(acted).toBe(true);
    await flush();
  }
  expect(host.debugState!()!.phase).toBe('over');
}

function viewsIn(inbox: NetMessage[]): PlayerView[] {
  return inbox.filter((m): m is Extract<NetMessage, { t: 'view' }> => m.t === 'view').map((m) => m.view);
}

/** A running-game view must never expose the viewer's own numbers. */
function expectHidesOwn(v: PlayerView, ownStand: number[]): void {
  if (v.phase === 'over') return;
  expect(v.finalStands).toBeUndefined();
  expect(v.opponents.map((o) => o.id)).not.toContain(v.me);
  const tiles = [
    ...v.pool,
    ...v.myClues.map((c) => c.tile),
    ...v.opponents.flatMap((o) => [...o.stand, ...o.clues.map((c) => c.tile)]),
  ];
  for (const n of ownStand) expect(tiles).not.toContain(n);
  expect(JSON.stringify(v)).not.toContain(JSON.stringify(ownStand));
  expect(Object.keys(v)).not.toContain('supply');
}

describe('codes and names', () => {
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

  it('cleans, defaults and dedupes names', () => {
    expect(cleanName('  Sam   Smith ')).toBe('Sam Smith');
    expect(cleanName('x'.repeat(50))).toHaveLength(MAX_NAME_LENGTH);
    expect(cleanName(42)).toBe('');
    const long = 'y'.repeat(MAX_NAME_LENGTH);
    expect(
      uniqueNames([
        { requested: 'Sam', id: 0 },
        { requested: 'sam', id: 1 },
        { requested: '', id: 2 },
        { requested: 'Sam', id: 3 },
      ]),
    ).toEqual(['Sam', 'sam (2)', 'Player 3', 'Sam (3)']);
    const [a, b] = uniqueNames([
      { requested: long, id: 0 },
      { requested: long, id: 1 },
    ]);
    expect(a).toBe(long);
    expect(b.endsWith(' (2)')).toBe(true);
    expect(b.length).toBeLessThanOrEqual(MAX_NAME_LENGTH);
  });
});

describe('online waiting room (in-memory transport)', () => {
  it('3 guests fill a 4-seat table, names are deduped, seats reach everyone, the 5th is rejected as full', async () => {
    const t = await openTable(1, []);
    expect(t.host.statuses).toEqual(['waiting']);
    expect(t.host.seats()).toEqual([{ id: 0, name: 'Hosty', isHost: true, isAI: false, connected: true }]);
    expect(t.host.view()).toBeNull();
    expect(t.host.session.debugState!()).toBeNull();
    expect(await t.host.session.act({ type: 'reveal', color: 0 })).toMatchObject({ ok: false, code: 'NETWORK' });

    await t.join('Sam');
    await t.join('  sam ');
    await t.join('');
    await flush();
    const expected: TableSeat[] = [
      { id: 0, name: 'Hosty', isHost: true, isAI: false, connected: true },
      { id: 1, name: 'Sam', isHost: false, isAI: false, connected: true },
      { id: 2, name: 'sam (2)', isHost: false, isAI: false, connected: true },
      { id: 3, name: 'Player 4', isHost: false, isAI: false, connected: true },
    ];
    expect(t.host.seats()).toEqual(expected);
    t.guests.forEach((g, i) => {
      expect(g.seats()).toEqual(expected);
      expect(g.session.me).toBe(i + 1);
      expect(g.statuses).toEqual(['waiting']);
      expect(g.view()).toBeNull();
      expect(g.session.start).toBeUndefined();
      expect(g.session.debugState).toBeUndefined();
    });
    expect(t.host.statuses).toEqual(['waiting']);

    await expect(t.join('Late')).rejects.toThrow(/full/);
    expect(t.host.seats()).toHaveLength(4);
  });

  it('start is refused with only the host; acts before start are refused', async () => {
    const t = await openTable(1, []);
    expect(t.host.session.start!()).toMatchObject({ ok: false, error: expect.stringMatching(/at least 2/i) });
    expect(t.host.statuses).toEqual(['waiting']);
    const g = await t.join('Gus');
    expect(await g.session.act({ type: 'reveal', color: 0 })).toMatchObject({ ok: false, code: 'NETWORK' });
  });

  it('a guest leaving before start frees its seat; start compacts seats in join order', async () => {
    const t = await openTable(3, ['Ann', 'Bob', 'Cat']);
    const [ann, bob, cat] = t.guests;
    bob.session.dispose();
    await flush();
    expect(t.host.seats()!.map((s) => [s.id, s.name])).toEqual([
      [0, 'Hosty'],
      [1, 'Ann'],
      [3, 'Cat'],
    ]);
    expect(cat.seats()!.map((s) => s.id)).toEqual([0, 1, 3]);
    // A newcomer takes the lowest free seat but joined last.
    const dan = await t.join('Dan');
    expect(dan.session.me).toBe(2);
    expect(cat.session.me).toBe(3);

    expect(t.host.session.start!()).toEqual({ ok: true });
    await flush();
    expect(t.host.statuses).toEqual(['waiting', 'connected']);
    expect(t.host.seats()!.map((s) => [s.id, s.name])).toEqual([
      [0, 'Hosty'],
      [1, 'Ann'],
      [2, 'Cat'],
      [3, 'Dan'],
    ]);
    expect([ann.session.me, cat.session.me, dan.session.me]).toEqual([1, 2, 3]);
    for (const g of [ann, cat, dan]) {
      expect(g.view()!.me).toBe(g.session.me);
      expect(g.view()!.playerCount).toBe(4);
      expect(g.statuses).toEqual(['waiting', 'connected']);
      expect(g.seats()).toEqual(t.host.seats());
    }
    const state = t.host.session.debugState!()!;
    expect(state.players.map((p) => p.name)).toEqual(['Hosty', 'Ann', 'Cat', 'Dan']);
    expect(state.seed).toBe(3);
    expect(cat.view()).toEqual(projectView(state, 2));
    // The guest learned its final seat (welcome) before its first view.
    const catInbox = t.inboxes[2];
    const lastWelcome = catInbox.map((m, i) => [m, i] as const).filter(([m]) => m.t === 'welcome').at(-1)!;
    expect(lastWelcome[0]).toEqual({ t: 'welcome', me: 2 });
    expect(lastWelcome[1]).toBeLessThan(catInbox.findIndex((m) => m.t === 'view'));
  });

  it('a join after start is rejected as started', async () => {
    const t = await openTable(4, ['Ann']);
    expect(t.host.session.start!()).toEqual({ ok: true });
    await expect(t.join('Bob')).rejects.toThrow(/already started/);
    expect(t.host.seats()).toHaveLength(2);
  });

  it('onSeats and subscribe fire immediately with the current value', async () => {
    const t = await openTable(5, ['Ann']);
    t.host.session.start!();
    await flush();
    const got: unknown[] = [];
    t.guests[0].session.onSeats((s) => got.push(s));
    t.guests[0].session.subscribe((v) => got.push(v));
    t.host.session.onSeats((s) => got.push(s));
    t.host.session.subscribe((v) => got.push(v));
    expect(got).toHaveLength(4);
  });
});

describe('online games (in-memory transport)', () => {
  for (const guests of [1, 2, 3]) {
    it(`a full ${guests + 1}-player game plays to the end and every view stays private`, async () => {
      const t = await openTable(100 + guests, ['Ann', 'Bob', 'Cat'].slice(0, guests));
      const hostViews: PlayerView[] = [];
      t.host.session.subscribe((v) => hostViews.push(v));
      expect(t.host.session.start!()).toEqual({ ok: true });
      await flush();
      await playToEnd([t.host, ...t.guests]);
      await flush();

      const end = t.host.session.debugState!()!;
      expect(end.players).toHaveLength(guests + 1);
      expect(end.winner).not.toBeNull();
      expect(t.host.view()).toEqual(projectView(end, 0));
      t.guests.forEach((g) => {
        expect(g.view()).toEqual(projectView(end, g.session.me));
        expect(g.view()!.finalStands).toEqual(end.players.map((p) => p.stand));
      });
      // No player ever saw their own numbers while the game ran.
      for (const v of hostViews) expectHidesOwn(v, end.players[0].stand);
      t.inboxes.forEach((inbox, i) => {
        const views = viewsIn(inbox);
        expect(views.length).toBeGreaterThan(5);
        for (const v of views) expectHidesOwn(v, end.players[t.guests[i].session.me].stand);
        expect(new Set(inbox.map((m) => m.t))).toEqual(new Set(['welcome', 'seats', 'view', 'ack']));
      });
    });
  }

  it('views reach the guest before the ack of the action', async () => {
    const t = await openTable(seedStartingWith(1), ['Gus']);
    t.host.session.start!();
    await flush();
    const order: string[] = [];
    t.guests[0].session.subscribe((v) => order.push(`view:${v.phase}`));
    order.length = 0;
    const res = await t.guests[0].session.act({ type: 'reveal', color: 2 });
    order.push('ack');
    expect(res).toEqual({ ok: true });
    expect(order).toEqual(['view:clue', 'ack']);
  });

  it('play again: start after game over deals everyone a fresh game; refused mid-game', async () => {
    const t = await openTable(undefined, ['Ann', 'Bob']);
    expect(t.host.session.start!()).toEqual({ ok: true });
    await flush();
    expect(t.host.session.start!()).toMatchObject({ ok: false, error: expect.stringMatching(/in progress/) });
    await playToEnd([t.host, ...t.guests], 'easy');
    const first = t.host.session.debugState!()!;

    expect(t.host.session.start!()).toEqual({ ok: true });
    await flush();
    const second = t.host.session.debugState!()!;
    expect(second.seed).not.toBe(first.seed);
    expect(second.phase).toBe('reveal');
    expect(second.log).toEqual([]);
    expect(second.players.map((p) => p.name)).toEqual(['Hosty', 'Ann', 'Bob']);
    for (const p of [t.host, ...t.guests]) {
      expect(p.view()).toEqual(projectView(second, p.session.me));
      expect(p.statuses.at(-1)).toBe('connected');
    }
    await playToEnd([t.host, ...t.guests]);
  });

  it('restart seeds are derived deterministically from a given seed', async () => {
    const secondGame = async (): Promise<number> => {
      const t = await openTable(42, ['Ann']);
      t.host.session.start!();
      // Losing guess by the host ends a 2-player game at once.
      await t.host.session.act({ type: 'guess', numbers: [1, 2, 3, 4, 5].map((n) => n + 55) });
      expect(t.host.session.debugState!()!.phase).toBe('over');
      t.host.session.start!();
      return t.host.session.debugState!()!.seed;
    };
    const a = await secondGame();
    expect(a).not.toBe(42);
    expect(await secondGame()).toBe(a);
  });

  it('a guest cannot act for another seat', async () => {
    const seed = seedStartingWith(0, 3);
    const t = await openTable(seed, ['Ann']);
    const raw = t.listener.connect();
    disposers.push(() => raw.close());
    const inbox: NetMessage[] = [];
    raw.onMessage((m) => inbox.push(m));
    raw.send({ t: 'hello', name: 'Mallory' });
    await flush();
    expect(inbox[0]).toEqual({ t: 'welcome', me: 2 });
    t.host.session.start!();
    await flush();
    const before = JSON.stringify(t.host.session.debugState!());

    // Smuggle player ids in the envelope and the intent: they are ignored.
    raw.send({ t: 'act', id: 7, intent: { type: 'reveal', color: 0, player: 0 }, player: 0 } as unknown as NetMessage);
    raw.send({ t: 'act', id: 8, intent: { type: 'teleport' } } as unknown as NetMessage);
    raw.send({ t: 'act', id: 9, intent: null } as unknown as NetMessage);
    await flush();
    expect(inbox.filter((m) => m.t === 'ack')).toEqual([
      { t: 'ack', id: 7, result: expect.objectContaining({ ok: false, code: 'NOT_YOUR_TURN' }) },
      { t: 'ack', id: 8, result: expect.objectContaining({ ok: false, code: 'NETWORK' }) },
      { t: 'ack', id: 9, result: expect.objectContaining({ ok: false, code: 'NETWORK' }) },
    ]);
    expect(JSON.stringify(t.host.session.debugState!())).toBe(before);

    // A smuggled guess with someone else's id is applied to Mallory's own seat only.
    raw.send({ t: 'act', id: 10, intent: { type: 'guess', numbers: [56, 57, 58, 59, 60], player: 1 } } as unknown as NetMessage);
    await flush();
    const after = t.host.session.debugState!()!;
    expect(after.players[2].eliminated).toBe(true);
    expect(after.players[1].guessed).toBe(false);
    expect(after.phase).not.toBe('over');
  });

  it('acts sent before hello are refused', async () => {
    const t = await openTable(1, ['Ann']);
    t.host.session.start!();
    const raw = t.listener.connect();
    disposers.push(() => raw.close());
    const inbox: NetMessage[] = [];
    raw.onMessage((m) => inbox.push(m));
    raw.send({ t: 'act', id: 1, intent: { type: 'reveal', color: 0 } });
    await flush();
    expect(inbox).toEqual([{ t: 'ack', id: 1, result: expect.objectContaining({ ok: false, code: 'NETWORK' }) }]);
  });

  it('a guest dropping mid-game keeps its seat (connected:false) and can reclaim it by name', async () => {
    const t = await openTable(7, ['Ann', 'Bob']);
    t.host.session.start!();
    await flush();
    const [ann, bob] = t.guests;
    const annStatuses: SessionStatus[] = [];
    ann.session.onStatus((s) => annStatuses.push(s));
    ann.session.dispose();
    await flush();
    expect(t.host.seats()!.find((s) => s.id === 1)).toMatchObject({ name: 'Ann', connected: false });
    expect(bob.seats()!.find((s) => s.id === 1)).toMatchObject({ connected: false });
    expect(t.host.statuses).toEqual(['waiting', 'connected']);
    expect(annStatuses).toEqual(['connected', 'disconnected']);
    expect(await ann.session.act({ type: 'reveal', color: 0 })).toMatchObject({ ok: false, code: 'NETWORK' });

    await expect(t.join('Stranger')).rejects.toThrow(/already started/);
    const turn = t.host.session.debugState!()!.turn;
    const again = await t.join(' ann ');
    await flush();
    expect(again.session.me).toBe(1);
    expect(again.view()).toEqual(projectView(t.host.session.debugState!()!, 1));
    expect(again.view()!.turn).toBe(turn);
    expect(again.statuses.at(-1)).toBe('connected');
    expect(t.host.seats()!.every((s) => s.connected)).toBe(true);
    // The reclaimed seat cannot be taken twice.
    await expect(t.join('Ann')).rejects.toThrow(/already started/);
  });

  it('play again leaves out players who dropped', async () => {
    const t = await openTable(8, ['Ann', 'Bob']);
    t.host.session.start!();
    await flush();
    t.guests[0].session.dispose();
    await flush();
    await t.host.session.act({ type: 'guess', numbers: [56, 57, 58, 59, 60] });
    await t.guests[1].session.act({ type: 'guess', numbers: [56, 57, 58, 59, 60] });
    expect(t.host.session.debugState!()!.phase).toBe('over');
    expect(t.host.session.start!()).toEqual({ ok: true });
    await flush();
    expect(t.host.seats()!.map((s) => s.name)).toEqual(['Hosty', 'Bob']);
    expect(t.guests[1].session.me).toBe(1);
    expect(t.guests[1].view()!.playerCount).toBe(2);
  });

  it('guests see disconnected and NETWORK errors once the host goes away', async () => {
    const t = await openTable(9, ['Ann']);
    t.host.session.start!();
    await flush();
    t.host.session.dispose();
    await flush();
    expect(t.guests[0].statuses).toEqual(['waiting', 'connected', 'disconnected']);
    expect(await t.guests[0].session.act({ type: 'reveal', color: 1 })).toMatchObject({ ok: false, code: 'NETWORK' });
    expect(await t.host.session.act({ type: 'reveal', color: 1 })).toMatchObject({ ok: false, code: 'NETWORK' });
    expect(t.host.session.start!()).toMatchObject({ ok: false });
  });
});

describe('startVsAI', () => {
  it('has two seats, starts at once and reaches a finished game with aiDelayMs 0', async () => {
    const session = startVsAI({ level: 'hard', seed: 31, name: 'Me', aiDelayMs: 0 });
    disposers.push(() => session.dispose());
    const t = track(session);
    expect(session.me).toBe(0);
    expect(t.statuses).toEqual(['connected']);
    expect(t.seats()).toEqual([
      { id: 0, name: 'Me', isHost: true, isAI: false, connected: true },
      { id: 1, name: 'Hard AI', isHost: false, isAI: true, connected: true },
    ]);
    const s0 = session.debugState!()!;
    expect(s0.players.map((p) => p.name)).toEqual(['Me', 'Hard AI']);
    expect(s0.seed).toBe(31);
    expect(t.view()).toEqual(projectView(s0, 0));
    expect(session.start!()).toMatchObject({ ok: false });

    const rand = makeRng(99);
    await waitFor(() => {
      const v = t.view()!;
      if (v.phase === 'over') return true;
      const intent = decideAI(v, 'easy', rand);
      if (intent) void session.act(intent).then((r) => expect(r).toEqual({ ok: true }));
      return false;
    }, 10000);
    await flush(5);
    const end = session.debugState!()!;
    expect(end.phase).toBe('over');
    expect(end.winner).not.toBeNull();
    expect(t.view()).toEqual(projectView(end, 0));

    // Play again: a fresh game against the same AI, which keeps playing.
    expect(session.start!()).toEqual({ ok: true });
    const again = session.debugState!()!;
    expect(again.seed).not.toBe(31);
    expect(again.log.filter((e) => e.type !== 'reveal')).toEqual([]);
    expect(t.view()!.turn).toBe(1);
    if (again.current === 1) await waitFor(() => t.view()!.current === 0);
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
    const [a, b]: MemoryEnd[] = createMemoryPair();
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
  it('hostOnline + joinOnline over broadcast: waiting room, start, a move, leave', async () => {
    const { code, session: hostSession } = await hostOnline({ name: 'Bea', kind: 'broadcast', seed: seedStartingWith(1) });
    disposers.push(() => hostSession.dispose());
    expect(isValidCode(code)).toBe(true);
    const host = track(hostSession);
    expect(host.statuses).toEqual(['waiting']);

    const guestSession = await joinOnline({ code: code.toLowerCase(), name: 'Gus', kind: 'broadcast' });
    disposers.push(() => guestSession.dispose());
    const guest = track(guestSession);
    expect(guestSession.me).toBe(1);
    await waitFor(() => host.seats()!.length === 2);
    expect(guest.seats()!.map((s) => s.name)).toEqual(['Bea', 'Gus']);
    expect(guest.statuses).toEqual(['waiting']);

    expect(hostSession.start!()).toEqual({ ok: true });
    await waitFor(() => guest.view() !== null);
    expect(guest.statuses).toEqual(['waiting', 'connected']);
    expect(guest.view()!.opponents[0].name).toBe('Bea');
    expect(await guestSession.act({ type: 'reveal', color: 3 })).toEqual({ ok: true });
    await waitFor(() => host.view()!.phase === 'clue');

    guestSession.dispose();
    await waitFor(() => host.seats()![1].connected === false);
    expect(host.statuses.at(-1)).toBe('connected');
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
