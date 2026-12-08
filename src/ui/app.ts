import type { AILevel, GameSession, PlayerView, SessionStatus, TableSeat, TransportKind } from '../engine/types';
import { captureFocus, clear, h, restoreFocus } from './dom';
import { isHostSession, mountGame, type GameController } from './game';
import { renderLobby, type LobbyController } from './lobby';
import { renderWaitingRoom } from './waiting';

/** The session factory functions from src/net/session.ts (injected for testability). */
export interface SessionApi {
  startVsAI(opts: { level: AILevel; seed?: number; name?: string; aiDelayMs?: number }): GameSession;
  hostOnline(opts: { name: string; seed?: number; kind: TransportKind; code?: string }): Promise<{ code: string; session: GameSession }>;
  joinOnline(opts: { code: string; name: string; kind: TransportKind }): Promise<GameSession>;
}

export interface AppConfig {
  seed?: number;
  kind: TransportKind;
  joinCode?: string | null;
  /** location.origin + location.pathname */
  shareBase: string;
  storage?: Pick<Storage, 'getItem' | 'setItem'> | null;
}

export interface App {
  readonly session: GameSession | null;
  latestView(): PlayerView | null;
  showLobby(): void;
}

const NAME_KEY = 'hidden-five-name';

export function shareLink(base: string, code: string, kind: TransportKind): string {
  return `${base}?join=${encodeURIComponent(code)}${kind === 'broadcast' ? '&net=broadcast' : ''}`;
}

export function createApp(root: HTMLElement, api: SessionApi, config: AppConfig): App {
  let session: GameSession | null = null;
  let game: GameController | null = null;
  let lobby: LobbyController | null = null;
  let stopWatch: (() => void) | null = null;
  let playerName = readName();
  let joinCode = config.joinCode ?? null;
  /** Incremented whenever the current flow is abandoned, so stale async results are dropped. */
  let epoch = 0;

  function readName(): string {
    try {
      return config.storage?.getItem(NAME_KEY) ?? '';
    } catch {
      return '';
    }
  }
  function saveName(name: string) {
    playerName = name;
    try {
      config.storage?.setItem(NAME_KEY, name);
    } catch {
      /* storage unavailable */
    }
  }

  function teardown() {
    epoch++;
    stopWatch?.();
    stopWatch = null;
    game?.dispose();
    game = null;
    session?.dispose();
    session = null;
  }

  function showLobby() {
    teardown();
    root.dataset.screen = 'lobby';
    lobby = renderLobby(
      root,
      { defaultName: playerName, joinCode },
      {
        playAI: (level, name) => {
          saveName(name);
          startAI(level);
        },
        createTable: (name) => {
          saveName(name);
          void host();
        },
        joinTable: (code, name) => {
          saveName(name);
          void join(code);
        },
      },
    );
    // Only auto-prefill once: later lobby visits start clean.
    joinCode = null;
  }

  /**
   * Show the waiting room (online) until the session is 'connected' and a
   * view has arrived, then mount the game table for the rest of the session.
   */
  function enterSession(s: GameSession, code: string | null) {
    session = s;
    lobby = null;
    let status: SessionStatus = 'waiting';
    let seats: TableSeat[] = [];
    let hasView = false;
    let error: string | null = null;
    let starting = false;
    let armed = false;

    const update = () => {
      if (!armed || game || session !== s) return;
      if (status === 'connected' && hasView) {
        stopWatch?.();
        stopWatch = null;
        root.dataset.screen = 'table';
        game = mountGame(root, s, { backToLobby: () => showLobby() });
        return;
      }
      if (code === null) {
        root.dataset.screen = 'connecting';
        clear(root);
        root.appendChild(h('div', { class: 'panel center', role: 'status', testid: 'connecting', text: 'Starting the game…' }));
        return;
      }
      root.dataset.screen = 'waiting';
      const focus = captureFocus(root);
      renderWaitingRoom(
        root,
        {
          code,
          link: shareLink(config.shareBase, code, config.kind),
          seats,
          myId: s.me,
          isHost: isHostSession(s, seats, s.me),
          status,
          error,
          starting,
        },
        {
          start: () => {
            if (!s.start) return;
            error = null;
            starting = true;
            update();
            let res;
            try {
              res = s.start();
            } catch (err) {
              res = { ok: false as const, error: message(err) };
            }
            starting = false;
            if (!res.ok) error = res.error;
            update();
          },
          leave: () => showLobby(),
        },
      );
      restoreFocus(root, focus);
    };

    const unsubs = [
      s.onStatus((st) => {
        status = st;
        update();
      }),
      s.onSeats((list) => {
        seats = list;
        update();
      }),
      s.subscribe(() => {
        hasView = true;
        update();
      }),
    ];
    stopWatch = () => unsubs.forEach((u) => u());
    armed = true;
    update();
  }

  function startAI(level: AILevel) {
    teardown();
    try {
      enterSession(api.startVsAI({ level, seed: config.seed, name: playerName }), null);
    } catch (err) {
      showLobby();
      lobby?.setError(`Could not start the game: ${message(err)}`);
    }
  }

  async function host() {
    if (lobby) teardown();
    else showLobby();
    const my = epoch;
    lobby?.setBusy(true);
    lobby?.setStatus('Creating table…');
    try {
      const res = await api.hostOnline({ name: playerName, seed: config.seed, kind: config.kind });
      if (my !== epoch) {
        res.session.dispose();
        return;
      }
      enterSession(res.session, res.code);
    } catch (err) {
      if (my !== epoch) return;
      lobby?.setBusy(false);
      lobby?.setStatus('');
      lobby?.setError(`Could not create a table: ${message(err)}`);
    }
  }

  async function join(code: string) {
    if (lobby) teardown();
    else showLobby();
    const my = epoch;
    lobby?.setBusy(true);
    lobby?.setError('');
    lobby?.setStatus(`Joining table ${code}…`);
    try {
      const s = await api.joinOnline({ code, name: playerName, kind: config.kind });
      if (my !== epoch) {
        s.dispose();
        return;
      }
      enterSession(s, code);
    } catch (err) {
      if (my !== epoch) return;
      lobby?.setBusy(false);
      lobby?.setStatus('');
      lobby?.setError(`Could not join table ${code}: ${message(err)}`);
    }
  }

  return {
    get session() {
      return session;
    },
    latestView: () => game?.view() ?? null,
    showLobby,
  };
}

function message(err: unknown): string {
  if (err instanceof Error) return err.message;
  return err == null ? 'unknown error' : String(err);
}
