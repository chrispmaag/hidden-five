/**
 * Guest side of an online game. Wraps a Transport to the host as a GameSession.
 * The guest only ever holds its own PlayerView; the host decides everything.
 */
import type { GameSession, Intent, PlayerId, PlayerView, SessionStatus } from '../engine/types';
import { networkError, type ActResult, type NetMessage } from './protocol';
import type { Transport } from './transport';

export interface ClientOptions {
  name: string;
  /** Resend hello until welcomed (covers a host that is not listening yet). */
  helloRetryMs?: number;
  /** Give up joining after this long. */
  joinTimeoutMs?: number;
  /** Fail an act() that gets no ack within this long. */
  ackTimeoutMs?: number;
}

/** Resolves once the host has welcomed us; rejects on timeout, rejection or disconnect. */
export function connectClient(transport: Transport, opts: ClientOptions): Promise<GameSession> {
  const helloRetryMs = opts.helloRetryMs ?? 500;
  const joinTimeoutMs = opts.joinTimeoutMs ?? 15000;
  const ackTimeoutMs = opts.ackTimeoutMs ?? 20000;

  let me: PlayerId | null = null;
  let latest: PlayerView | null = null;
  let status: SessionStatus = 'waiting';
  let nextId = 1;
  const viewSubs = new Set<(v: PlayerView) => void>();
  const statusSubs = new Set<(s: SessionStatus) => void>();
  const pending = new Map<number, { resolve: (r: ActResult) => void; timer: ReturnType<typeof setTimeout> }>();

  const setStatus = (s: SessionStatus): void => {
    if (status === s) return;
    status = s;
    for (const cb of [...statusSubs]) cb(s);
  };

  const settle = (id: number, result: ActResult): void => {
    const p = pending.get(id);
    if (!p) return;
    pending.delete(id);
    clearTimeout(p.timer);
    p.resolve(result);
  };

  const session: GameSession = {
    get me(): PlayerId {
      return me ?? 1;
    },
    subscribe(cb) {
      viewSubs.add(cb);
      if (latest) cb(latest);
      return () => viewSubs.delete(cb);
    },
    onStatus(cb) {
      statusSubs.add(cb);
      cb(status);
      return () => statusSubs.delete(cb);
    },
    act(intent: Intent) {
      if (transport.closed) return Promise.resolve(networkError('Disconnected from the host.'));
      const id = nextId++;
      return new Promise<ActResult>((resolve) => {
        const timer = setTimeout(() => settle(id, networkError('The host did not respond.')), ackTimeoutMs);
        pending.set(id, { resolve, timer });
        transport.send({ t: 'act', id, intent });
      });
    },
    dispose() {
      transport.close();
    },
  };

  return new Promise<GameSession>((resolve, reject) => {
    /** True once the join promise is settled (either way). */
    let joined = false;
    const sendHello = (): void => transport.send({ t: 'hello', name: opts.name });
    const retry = setInterval(sendHello, helloRetryMs);
    const giveUp = setTimeout(() => fail(new Error('Timed out joining the table.')), joinTimeoutMs);
    const stopJoining = (): void => {
      clearInterval(retry);
      clearTimeout(giveUp);
    };
    const fail = (err: Error): void => {
      if (joined) return;
      joined = true;
      stopJoining();
      // Reject before closing: close() fires onClose synchronously, which calls fail() again.
      reject(err);
      transport.close();
    };

    transport.onMessage((msg: NetMessage) => {
      switch (msg.t) {
        case 'welcome':
          me = msg.me;
          if (!joined) {
            joined = true;
            stopJoining();
            setStatus('connected');
            resolve(session);
          }
          break;
        case 'view':
          latest = msg.view;
          for (const cb of [...viewSubs]) cb(msg.view);
          break;
        case 'ack':
          settle(msg.id, msg.result);
          break;
        case 'reject':
          fail(new Error(msg.reason));
          break;
      }
    });
    transport.onClose(() => {
      for (const id of [...pending.keys()]) settle(id, networkError('Disconnected from the host.'));
      setStatus('disconnected');
      fail(new Error('Connection closed before joining.'));
    });
    sendHello();
  });
}
