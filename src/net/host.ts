/**
 * Authoritative host side.
 *
 * GameHost  – owns the GameState and pushes a fresh projectView to every
 *             subscribed seat whenever the state changes. Views are delivered
 *             synchronously inside act(), so a remote guest always receives
 *             the new view before the ack for its action.
 * TableHost – the table around it: seats (host, remote guests, AI), the
 *             waiting room, start / play again, seat compaction, names,
 *             disconnects and rejoins.
 * attachAISeat – drives one seat with decideAI from that seat's view only.
 */
import { decideAI } from '../engine/ai';
import { applyAction, cloneState, createGame, intentToAction } from '../engine/game';
import { makeRng } from '../engine/rng';
import { projectView } from '../engine/view';
import {
  MAX_NAME_LENGTH,
  MAX_PLAYERS,
  MIN_PLAYERS,
  type AILevel,
  type CreateGameOptions,
  type GameState,
  type Intent,
  type PlayerId,
  type PlayerView,
  type SessionStatus,
  type StartResult,
  type TableSeat,
} from '../engine/types';
import { networkError, sanitizeIntent, type ActResult, type NetMessage, type RejectReason } from './protocol';
import type { Transport } from './transport';

// ---------------------------------------------------------------------------
// GameHost
// ---------------------------------------------------------------------------

export class GameHost {
  private state: GameState | null = null;
  private viewSubs = new Map<PlayerId, Set<(v: PlayerView) => void>>();

  get started(): boolean {
    return this.state !== null;
  }

  get phase(): GameState['phase'] | null {
    return this.state?.phase ?? null;
  }

  /** Deep copy of the authoritative state (debug/testing only). */
  debugState(): GameState | null {
    return this.state ? cloneState(this.state) : null;
  }

  /** Creates a (new) game and broadcasts the first views. */
  start(opts: CreateGameOptions): void {
    this.state = createGame(opts);
    this.broadcast();
  }

  /** The seat's view, or null if there is no game or the seat is not in it. */
  view(player: PlayerId): PlayerView | null {
    return this.state && player < this.state.players.length ? projectView(this.state, player) : null;
  }

  /** Subscribes to one seat's views; fires immediately if a game is running. */
  subscribe(player: PlayerId, cb: (v: PlayerView) => void): () => void {
    let set = this.viewSubs.get(player);
    if (!set) this.viewSubs.set(player, (set = new Set()));
    set.add(cb);
    const v = this.view(player);
    if (v) cb(v);
    return () => set!.delete(cb);
  }

  /** Applies an intent for `player`. On success every seat gets its new view before this returns. */
  act(player: PlayerId, rawIntent: unknown): ActResult {
    if (!this.state) return networkError('The game has not started yet.');
    const intent = sanitizeIntent(rawIntent);
    if (!intent) return networkError('Malformed intent.');
    const res = applyAction(this.state, intentToAction(intent, player));
    if (!res.ok) return { ok: false, code: res.code, error: res.error };
    this.state = res.state;
    this.broadcast();
    return { ok: true };
  }

  private broadcast(): void {
    for (const [player, subs] of this.viewSubs) {
      const v = this.view(player);
      if (!v) continue;
      for (const cb of [...subs]) {
        try {
          cb(v);
        } catch (err) {
          console.error('[hidden-five] seat callback failed', err);
        }
      }
    }
  }
}

// ---------------------------------------------------------------------------
// AI seat
// ---------------------------------------------------------------------------

export interface AISeatOptions {
  /** Delay before the AI acts after a view change (ms). */
  delayMs?: number;
  rand: () => number;
}

/**
 * Drives `player` with decideAI. After every view change the AI re-evaluates
 * (after `delayMs`), so it can also guess on other players' turns. Only the
 * seat's PlayerView is given to the AI.
 */
export function attachAISeat(host: GameHost, player: PlayerId, level: AILevel, opts: AISeatOptions): () => void {
  const delay = Math.max(0, opts.delayMs ?? 700);
  let latest: PlayerView | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let stopped = false;

  const run = (): void => {
    timer = null;
    if (stopped || !latest) return;
    const intent: Intent | null = decideAI(latest, level, opts.rand);
    if (!intent) return;
    const res = host.act(player, intent);
    // A rejected AI intent would be a bug; don't spin on it.
    if (!res.ok) console.error('[hidden-five] AI intent rejected', intent, res);
  };

  const unsub = host.subscribe(player, (view) => {
    latest = view;
    if (timer) clearTimeout(timer);
    timer = null;
    if (stopped || view.phase === 'over') return;
    timer = setTimeout(run, delay);
  });

  return () => {
    stopped = true;
    if (timer) clearTimeout(timer);
    unsub();
  };
}

// ---------------------------------------------------------------------------
// Names
// ---------------------------------------------------------------------------

/** Trims, collapses whitespace and caps at MAX_NAME_LENGTH. Non-strings become ''. */
export function cleanName(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/\s+/g, ' ').trim().slice(0, MAX_NAME_LENGTH).trim();
}

/**
 * Display names for seats given in priority order (earlier keeps its name):
 * empty → "Player <seat+1>", duplicates (case-insensitive) → "Sam (2)", "Sam (3)",
 * always within MAX_NAME_LENGTH.
 */
export function uniqueNames(entries: { requested: string; id: PlayerId }[]): string[] {
  const taken = new Set<string>();
  return entries.map(({ requested, id }) => {
    const base = requested || `Player ${id + 1}`;
    let name = base;
    for (let k = 2; taken.has(name.toLowerCase()); k++) {
      const suffix = ` (${k})`;
      name = base.slice(0, MAX_NAME_LENGTH - suffix.length).trimEnd() + suffix;
    }
    taken.add(name.toLowerCase());
    return name;
  });
}

// ---------------------------------------------------------------------------
// TableHost
// ---------------------------------------------------------------------------

interface SeatRec {
  id: PlayerId;
  kind: 'host' | 'remote' | 'ai';
  /** Cleaned name as asked for (before defaults/dedupe); used to match rejoins. */
  requested: string;
  name: string;
  connected: boolean;
  /** Join order; seats are compacted in this order at start(). */
  order: number;
  transport: Transport | null;
  ai?: { level: AILevel; rand: () => number; delayMs?: number };
  /** Stops this seat's view feed (remote) or AI driver. */
  detachFeed: (() => void) | null;
}

export interface TableHostOptions {
  hostName: string;
  /** Fixed seed for the first game; restarts derive further seeds from it. Random if omitted. */
  seed?: number;
}

/**
 * A table hosted in this page. Seat 0 is the local host player.
 * - Before the first start: guests take the lowest free seat; leaving frees it.
 * - start(): drops disconnected guests, compacts seats to 0..N-1 in join
 *   order, tells each guest its final seat, and deals a new game.
 * - After a start, nobody new can join ('started'); a dropped guest's seat is
 *   kept (connected:false) and can be reclaimed by a hello with the same name.
 */
export class TableHost {
  readonly game = new GameHost();
  private seats: SeatRec[] = [];
  private seatSubs = new Set<(seats: TableSeat[]) => void>();
  private statusSubs = new Set<(s: SessionStatus) => void>();
  private links = new Set<Transport>();
  private status: SessionStatus = 'waiting';
  private nextOrder = 0;
  private gamesStarted = 0;
  private readonly seedRng: (() => number) | null;
  private readonly firstSeed: number | undefined;

  constructor(opts: TableHostOptions) {
    this.firstSeed = opts.seed;
    // Restart seeds are derived from a given seed so seeded tables replay identically.
    this.seedRng = opts.seed === undefined ? null : makeRng(opts.seed ^ 0x2545f491);
    this.seats.push(this.newSeat(0, 'host', cleanName(opts.hostName)));
    this.renameAll();
  }

  // ----- observation -------------------------------------------------------

  tableSeats(): TableSeat[] {
    return this.seats.map((s) => ({
      id: s.id,
      name: s.name,
      isHost: s.kind === 'host',
      isAI: s.kind === 'ai',
      connected: s.connected,
    }));
  }

  onSeats(cb: (seats: TableSeat[]) => void): () => void {
    this.seatSubs.add(cb);
    cb(this.tableSeats());
    return () => this.seatSubs.delete(cb);
  }

  onStatus(cb: (s: SessionStatus) => void): () => void {
    this.statusSubs.add(cb);
    cb(this.status);
    return () => this.statusSubs.delete(cb);
  }

  // ----- seats -------------------------------------------------------------

  /** Adds an AI player in the next free seat (before the first start). */
  addAI(name: string, level: AILevel, opts: { rand: () => number; delayMs?: number }): PlayerId | null {
    if (this.gamesStarted > 0 || this.seats.length >= MAX_PLAYERS) return null;
    const seat = this.newSeat(this.freeSeatId(), 'ai', cleanName(name));
    seat.ai = { level, rand: opts.rand, delayMs: opts.delayMs };
    this.insert(seat);
    return seat.id;
  }

  /** Serves one guest connection: hello → seat, act → applied for that seat only. */
  accept(t: Transport): void {
    this.links.add(t);
    let seat: SeatRec | null = null;
    t.onMessage((msg: NetMessage) => {
      if (!msg || typeof msg !== 'object') return;
      if (msg.t === 'hello') {
        if (seat) {
          // Repeated hello (the guest retries until welcomed): just re-confirm.
          t.send({ t: 'welcome', me: seat.id });
          t.send({ t: 'seats', seats: this.tableSeats() });
          return;
        }
        const res = this.admit(t, cleanName(msg.name));
        if (typeof res === 'string') {
          t.send({ t: 'reject', reason: res });
          t.close();
          return;
        }
        seat = res;
      } else if (msg.t === 'act') {
        const mine = seat && seat.transport === t ? seat : null;
        const result = mine ? this.game.act(mine.id, msg.intent) : networkError('You do not have a seat at this table.');
        t.send({ t: 'ack', id: msg.id, result });
      }
    });
    t.onClose(() => {
      this.links.delete(t);
      if (seat && seat.transport === t) this.drop(seat);
    });
  }

  private admit(t: Transport, requested: string): SeatRec | RejectReason {
    if (this.gamesStarted > 0) {
      // Only a dropped player may come back, identified by name.
      const key = requested.toLowerCase();
      const seat = this.seats.find(
        (s) => s.kind === 'remote' && !s.connected && key !== '' && (s.requested.toLowerCase() === key || s.name.toLowerCase() === key),
      );
      if (!seat) return 'started';
      seat.transport = t;
      seat.connected = true;
      t.send({ t: 'welcome', me: seat.id });
      this.emitSeats();
      this.attachFeed(seat);
      return seat;
    }
    if (this.seats.length >= MAX_PLAYERS) return 'full';
    const seat = this.newSeat(this.freeSeatId(), 'remote', requested);
    seat.transport = t;
    t.send({ t: 'welcome', me: seat.id });
    this.insert(seat);
    return seat;
  }

  private drop(seat: SeatRec): void {
    seat.detachFeed?.();
    seat.detachFeed = null;
    seat.transport = null;
    if (this.gamesStarted === 0) {
      // Waiting room: the seat is simply freed.
      this.seats = this.seats.filter((s) => s !== seat);
      this.renameAll();
    } else {
      seat.connected = false;
    }
    this.emitSeats();
  }

  // ----- start / play again ------------------------------------------------

  start(): StartResult {
    const phase = this.game.phase;
    if (phase !== null && phase !== 'over') return { ok: false, error: 'A game is already in progress.' };
    // Seats that dropped out cannot play; they are left out of the new game.
    const playing = this.seats.filter((s) => s.connected).sort((a, b) => a.order - b.order);
    if (playing.length < MIN_PLAYERS) {
      return { ok: false, error: `At least ${MIN_PLAYERS} players are needed to start.` };
    }

    for (const s of this.seats) {
      s.detachFeed?.();
      s.detachFeed = null;
    }
    playing.forEach((s, i) => (s.id = i as PlayerId));
    this.seats = playing;
    this.renameAll();

    const seed = this.nextSeed();
    this.gamesStarted++;
    for (const s of this.seats) s.transport?.send({ t: 'welcome', me: s.id });
    this.emitSeats();
    this.game.start({ seed, names: this.seats.map((s) => s.name) });
    for (const s of this.seats) this.attachFeed(s);
    this.setStatus('connected');
    return { ok: true };
  }

  dispose(): void {
    for (const s of this.seats) s.detachFeed?.();
    for (const t of [...this.links]) t.close();
    this.seatSubs.clear();
    this.statusSubs.clear();
  }

  // ----- internals ---------------------------------------------------------

  private newSeat(id: PlayerId, kind: SeatRec['kind'], requested: string): SeatRec {
    return { id, kind, requested, name: '', connected: true, order: this.nextOrder++, transport: null, detachFeed: null };
  }

  private insert(seat: SeatRec): void {
    this.seats.push(seat);
    this.seats.sort((a, b) => a.id - b.id);
    this.renameAll();
    this.emitSeats();
  }

  private freeSeatId(): PlayerId {
    for (let id = 0; id < MAX_PLAYERS; id++) if (!this.seats.some((s) => s.id === id)) return id as PlayerId;
    throw new Error('No free seat');
  }

  /** Names are only recomputed between games; during a game they are fixed in the state. */
  private renameAll(): void {
    const byOrder = [...this.seats].sort((a, b) => a.order - b.order);
    uniqueNames(byOrder).forEach((name, i) => (byOrder[i].name = name));
  }

  private nextSeed(): number {
    if (this.gamesStarted === 0 && this.firstSeed !== undefined) return this.firstSeed;
    const r = this.seedRng ?? Math.random;
    return Math.floor(r() * 2 ** 31);
  }

  private attachFeed(seat: SeatRec): void {
    if (!this.game.started) return;
    if (seat.kind === 'remote' && seat.transport) {
      const t = seat.transport;
      seat.detachFeed = this.game.subscribe(seat.id, (view) => t.send({ t: 'view', view }));
    } else if (seat.kind === 'ai' && seat.ai) {
      seat.detachFeed = attachAISeat(this.game, seat.id, seat.ai.level, { rand: seat.ai.rand, delayMs: seat.ai.delayMs });
    }
  }

  private emitSeats(): void {
    const seats = this.tableSeats();
    for (const s of this.seats) s.transport?.send({ t: 'seats', seats });
    for (const cb of [...this.seatSubs]) cb(seats);
  }

  private setStatus(s: SessionStatus): void {
    if (s === this.status) return;
    this.status = s;
    for (const cb of [...this.statusSubs]) cb(s);
  }
}
