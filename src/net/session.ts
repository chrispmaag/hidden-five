/**
 * Session factory: the only networking API the UI needs.
 *
 *   startVsAI   – in-page host; human = player 0, AI = player 1
 *   hostOnline  – in-page host; this browser = player 0, remote guest = player 1
 *   joinOnline  – guest; talks to a remote host over PeerJS or BroadcastChannel
 *
 * Every GameSession.subscribe / onStatus call fires immediately with the
 * latest value (if any) and then on every change.
 */
import type {
  AILevel,
  GameSession,
  GameState,
  Intent,
  PlayerId,
  PlayerView,
  SessionStatus,
  TransportKind,
} from '../engine/types';
import { makeRng } from '../engine/rng';
import { GameHost, attachAISeat, serveRemoteSeat } from './host';
import { connectClient } from './client';
import { networkError, type ActResult } from './protocol';
import { withHeartbeat, type HeartbeatOptions, type Transport, type TransportListener } from './transport';
import { broadcastConnect, broadcastListen } from './broadcast';
import { CodeTakenError, peerConnect, peerListen } from './peer';

// ---------------------------------------------------------------------------
// Table codes
// ---------------------------------------------------------------------------

/** Uppercase letters and digits without look-alikes (no I, L, O, 0, 1). */
export const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const CODE_LENGTH = 5;

export function randomCode(): string {
  const bytes = new Uint32Array(CODE_LENGTH);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) crypto.getRandomValues(bytes);
  else for (let i = 0; i < CODE_LENGTH; i++) bytes[i] = Math.floor(Math.random() * 2 ** 32);
  return Array.from(bytes, (b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join('');
}

/** Uppercases and strips whitespace/dashes from user-typed codes. */
export function normalizeCode(code: string): string {
  return code.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function isValidCode(code: string): boolean {
  return code.length === CODE_LENGTH && [...code].every((ch) => CODE_ALPHABET.includes(ch));
}

function randomSeed(): number {
  return Math.floor(Math.random() * 2 ** 31);
}

/** Generous timeout: hidden tabs may only run timers about once a minute. */
const HEARTBEAT: HeartbeatOptions = { intervalMs: 5000, timeoutMs: 150000 };

// ---------------------------------------------------------------------------
// Host-side session (shared by vs-AI and online host)
// ---------------------------------------------------------------------------

class StatusBox {
  private subs = new Set<(s: SessionStatus) => void>();
  constructor(public value: SessionStatus) {}
  set(s: SessionStatus): void {
    if (s === this.value) return;
    this.value = s;
    for (const cb of [...this.subs]) cb(s);
  }
  subscribe(cb: (s: SessionStatus) => void): () => void {
    this.subs.add(cb);
    cb(this.value);
    return () => this.subs.delete(cb);
  }
}

function hostSession(host: GameHost, me: PlayerId, status: StatusBox, onDispose: () => void): GameSession {
  let disposed = false;
  const unsubs = new Set<() => void>();
  return {
    me,
    subscribe(cb: (v: PlayerView) => void) {
      const unsub = host.subscribe(me, cb);
      unsubs.add(unsub);
      return () => {
        unsubs.delete(unsub);
        unsub();
      };
    },
    onStatus(cb) {
      return status.subscribe(cb);
    },
    act(intent: Intent): Promise<ActResult> {
      if (disposed) return Promise.resolve(networkError('This game has been closed.'));
      return Promise.resolve(host.act(me, intent));
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const u of unsubs) u();
      unsubs.clear();
      onDispose();
    },
    debugState(): GameState | null {
      return host.debugState();
    },
  };
}

// ---------------------------------------------------------------------------
// Vs AI
// ---------------------------------------------------------------------------

export interface VsAIOptions {
  level: AILevel;
  seed?: number;
  name?: string;
  /** Delay before each AI move, in ms (default 700). */
  aiDelayMs?: number;
}

export function startVsAI(opts: VsAIOptions): GameSession {
  const seed = opts.seed ?? randomSeed();
  const host = new GameHost();
  // The AI's own randomness is derived from the seed so ?seed=N games replay identically.
  const detachAI = attachAISeat(host, 1, opts.level, {
    delayMs: opts.aiDelayMs ?? 700,
    rand: makeRng(seed ^ 0x5eed5eed),
  });
  host.start({ seed, names: [opts.name?.trim() || 'You', opts.level === 'hard' ? 'Hard AI' : 'Easy AI'] });
  return hostSession(host, 0, new StatusBox('connected'), detachAI);
}

// ---------------------------------------------------------------------------
// Online host
// ---------------------------------------------------------------------------

export interface HostWithListenerOptions {
  name: string;
  seed?: number;
  heartbeat?: HeartbeatOptions | null;
}

/**
 * Runs an online host on any TransportListener. The first guest to say hello
 * takes seat 1 and starts the game; later guests are rejected while that
 * guest is connected. If the guest drops, a new connection (e.g. the same
 * player reloading) may reclaim seat 1 and continues the same game.
 */
export function hostWithListener(listener: TransportListener, opts: HostWithListenerOptions): GameSession {
  const host = new GameHost();
  const status = new StatusBox('waiting');
  const seed = opts.seed ?? randomSeed();
  const hostName = opts.name.trim() || 'Host';
  const links = new Set<Transport>();
  let seatHolder: Transport | null = null;

  const unsubConn = listener.onConnection((raw) => {
    const t = opts.heartbeat ? withHeartbeat(raw, opts.heartbeat) : raw;
    links.add(t);
    serveRemoteSeat(host, t, 1, {
      onHello(guestName) {
        if (seatHolder && seatHolder !== t && !seatHolder.closed) return false;
        seatHolder = t;
        if (!host.started) host.start({ seed, names: [hostName, guestName.trim() || 'Guest'] });
        status.set('connected');
      },
      onClose() {
        links.delete(t);
        if (seatHolder !== t) return;
        seatHolder = null;
        status.set(host.started ? 'disconnected' : 'waiting');
      },
    });
  });

  return hostSession(host, 0, status, () => {
    unsubConn();
    for (const t of [...links]) t.close();
    listener.close();
  });
}

export interface HostOnlineOptions {
  name: string;
  seed?: number;
  kind: TransportKind;
  code?: string;
}

export async function hostOnline(opts: HostOnlineOptions): Promise<{ code: string; session: GameSession }> {
  const fixed = opts.code ? normalizeCode(opts.code) : null;
  for (let attempt = 0; ; attempt++) {
    const code = fixed ?? randomCode();
    try {
      const listener = opts.kind === 'peer' ? await peerListen(code) : broadcastListen(code);
      return { code, session: hostWithListener(listener, { name: opts.name, seed: opts.seed, heartbeat: HEARTBEAT }) };
    } catch (err) {
      // A random code that happens to be taken: just pick another.
      if (err instanceof CodeTakenError && !fixed && attempt < 5) continue;
      throw err;
    }
  }
}

// ---------------------------------------------------------------------------
// Online guest
// ---------------------------------------------------------------------------

export interface JoinOnlineOptions {
  code: string;
  name: string;
  kind: TransportKind;
}

export async function joinOnline(opts: JoinOnlineOptions): Promise<GameSession> {
  const code = normalizeCode(opts.code);
  if (!isValidCode(code)) throw new Error(`"${opts.code}" is not a valid table code.`);
  const raw = opts.kind === 'peer' ? await peerConnect(code) : broadcastConnect(code);
  return joinWithTransport(raw, { name: opts.name, heartbeat: HEARTBEAT });
}

/** Guest session over an already-open transport (used by joinOnline and tests). */
export function joinWithTransport(
  raw: Transport,
  opts: { name: string; heartbeat?: HeartbeatOptions | null; joinTimeoutMs?: number },
): Promise<GameSession> {
  const t = opts.heartbeat ? withHeartbeat(raw, opts.heartbeat) : raw;
  return connectClient(t, { name: opts.name.trim() || 'Guest', joinTimeoutMs: opts.joinTimeoutMs });
}
