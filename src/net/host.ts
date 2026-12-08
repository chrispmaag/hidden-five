/**
 * Authoritative host loop. Owns the GameState and pushes a fresh
 * projectView to every seat whenever the state changes.
 *
 * Seats:
 *  - local seat:  host.subscribe(player, cb) + host.act(player, intent)
 *  - remote seat: serveRemoteSeat(host, transport, player)
 *  - AI seat:     attachAISeat(host, player, level)
 * Views are delivered synchronously inside act(), before act() returns, so a
 * remote guest always receives the new view before the ack for its action.
 */
import { decideAI } from '../engine/ai';
import { applyAction, cloneState, createGame, intentToAction } from '../engine/game';
import { projectView } from '../engine/view';
import type { AILevel, CreateGameOptions, GameState, Intent, PlayerId, PlayerView } from '../engine/types';
import { networkError, sanitizeIntent, type ActResult, type NetMessage } from './protocol';
import type { Transport } from './transport';

export class GameHost {
  private state: GameState | null = null;
  private viewSubs = new Map<PlayerId, Set<(v: PlayerView) => void>>();

  get started(): boolean {
    return this.state !== null;
  }

  /** Deep copy of the authoritative state (debug/testing only). */
  debugState(): GameState | null {
    return this.state ? cloneState(this.state) : null;
  }

  /** Creates the game and broadcasts the first views. */
  start(opts: CreateGameOptions): void {
    this.state = createGame(opts);
    this.broadcast();
  }

  view(player: PlayerId): PlayerView | null {
    return this.state ? projectView(this.state, player) : null;
  }

  /** Subscribes to one seat's views; fires immediately if a game is running. */
  subscribe(player: PlayerId, cb: (v: PlayerView) => void): () => void {
    let set = this.viewSubs.get(player);
    if (!set) this.viewSubs.set(player, (set = new Set()));
    set.add(cb);
    if (this.state) cb(projectView(this.state, player));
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
    const state = this.state;
    if (!state) return;
    for (const [player, subs] of this.viewSubs) {
      for (const cb of [...subs]) {
        try {
          cb(projectView(state, player));
        } catch (err) {
          console.error('[hidden-five] seat callback failed', err);
        }
      }
    }
  }
}

export interface RemoteSeatHooks {
  /**
   * First (or repeated) hello from this connection, before the welcome is sent.
   * Return false to refuse the seat: the guest gets {t:'reject'} and the link is closed.
   */
  onHello?(name: string): boolean | void;
  onClose?(): void;
}

/**
 * Binds a guest connection to `player`. Every act from this connection is
 * applied for that seat only — any player id inside the message is ignored.
 */
export function serveRemoteSeat(host: GameHost, transport: Transport, player: PlayerId, hooks: RemoteSeatHooks = {}): () => void {
  let unsubView: (() => void) | null = null;

  const unsubMsg = transport.onMessage((msg: NetMessage) => {
    if (!msg || typeof msg !== 'object') return;
    if (msg.t === 'hello') {
      const name = typeof msg.name === 'string' ? msg.name.slice(0, 40) : '';
      if (hooks.onHello?.(name) === false) {
        transport.send({ t: 'reject', reason: 'This table already has two players.' });
        transport.close();
        return;
      }
      transport.send({ t: 'welcome', me: player });
      unsubView?.();
      // Fires immediately with the current view if the game is running.
      unsubView = host.subscribe(player, (view) => transport.send({ t: 'view', view }));
    } else if (msg.t === 'act') {
      const id = msg.id;
      const result = unsubView ? host.act(player, msg.intent) : networkError('Say hello first.');
      transport.send({ t: 'ack', id, result });
    }
  });

  const unsubClose = transport.onClose(() => {
    detach();
    hooks.onClose?.();
  });

  const detach = (): void => {
    unsubMsg();
    unsubClose();
    unsubView?.();
    unsubView = null;
  };
  return detach;
}

export interface AISeatOptions {
  /** Delay before the AI acts after a view change (ms). */
  delayMs?: number;
  rand: () => number;
}

/**
 * Drives `player` with decideAI. After every view change the AI re-evaluates
 * (after `delayMs`), so it can also guess on the opponent's turn. Only the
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
    if (stopped || view.phase === 'over') return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(run, delay);
  });

  return () => {
    stopped = true;
    if (timer) clearTimeout(timer);
    unsub();
  };
}
