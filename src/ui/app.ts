import type { AILevel, GameSession, PlayerView, TransportKind } from '../engine/types';
import { mountGame, type GameController } from './game';
import { renderLobby, type LobbyController } from './lobby';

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
  /** Retries for a guest re-joining after "Play again" while the host re-opens the table. */
  rejoinAttempts?: number;
  rejoinDelayMs?: number;
}

type Mode = { kind: 'ai'; level: AILevel } | { kind: 'host'; code: string } | { kind: 'guest'; code: string };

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
  let stopStatus: (() => void) | null = null;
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
    stopStatus?.();
    stopStatus = null;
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
          void join(code, 1);
        },
        cancelHosting: () => {
          teardown();
          lobby?.hideHosting();
          lobby?.setBusy(false);
        },
      },
    );
    // Only auto-prefill once: later lobby visits start clean.
    joinCode = null;
  }

  function startGame(s: GameSession, mode: Mode) {
    session = s;
    lobby = null;
    root.dataset.screen = 'table';
    game = mountGame(root, s, {
      playAgain: () => playAgain(mode),
      backToLobby: () => showLobby(),
    });
  }

  function startAI(level: AILevel) {
    teardown();
    try {
      startGame(api.startVsAI({ level, seed: config.seed, name: playerName }), { kind: 'ai', level });
    } catch (err) {
      showLobby();
      lobby?.setError(`Could not start the game: ${message(err)}`);
    }
  }

  async function host(code?: string) {
    if (lobby) teardown();
    else showLobby();
    const my = epoch;
    lobby?.hideHosting();
    lobby?.setBusy(true);
    lobby?.setStatus('Creating table…');
    try {
      // When re-opening the same code after "Play again", the old table may
      // take a moment to release it, so retry a few times.
      const attempts = code ? (config.rejoinAttempts ?? 8) : 1;
      let res: { code: string; session: GameSession } | null = null;
      for (let i = 0; !res; i++) {
        try {
          res = await api.hostOnline({ name: playerName, seed: config.seed, kind: config.kind, code });
        } catch (err) {
          if (i + 1 >= attempts || my !== epoch) throw err;
          await new Promise((r) => setTimeout(r, config.rejoinDelayMs ?? 1500));
        }
      }
      if (my !== epoch) {
        res.session.dispose();
        return;
      }
      session = res.session;
      lobby?.setStatus('');
      lobby?.showHosting(res.code, shareLink(config.shareBase, res.code, config.kind));
      // Allow switching to a solo game while waiting.
      lobby?.setBusy(false);
      const createBtn = root.querySelector<HTMLButtonElement>('[data-testid="create-table"]');
      if (createBtn) createBtn.disabled = true;
      const hosted = res.session;
      stopStatus = hosted.onStatus((status) => {
        if (my !== epoch) return;
        if (status === 'connected' && !game) {
          startGame(hosted, { kind: 'host', code: res.code });
        } else if (status === 'disconnected' && !game) {
          teardown();
          lobby?.hideHosting();
          lobby?.setBusy(false);
          lobby?.setError('The table was closed. Try creating it again.');
        }
      });
    } catch (err) {
      if (my !== epoch) return;
      lobby?.setBusy(false);
      lobby?.setStatus('');
      lobby?.setError(`Could not create a table: ${message(err)}`);
    }
  }

  async function join(code: string, attempts: number) {
    if (lobby) teardown();
    else showLobby();
    const my = epoch;
    lobby?.setBusy(true);
    lobby?.setError('');
    lobby?.setStatus(`Joining table ${code}…`);
    let lastErr: unknown = null;
    for (let i = 0; i < attempts; i++) {
      if (i > 0) await new Promise((r) => setTimeout(r, config.rejoinDelayMs ?? 1500));
      if (my !== epoch) return;
      try {
        const s = await api.joinOnline({ code, name: playerName, kind: config.kind });
        if (my !== epoch) {
          s.dispose();
          return;
        }
        startGame(s, { kind: 'guest', code });
        return;
      } catch (err) {
        lastErr = err;
      }
    }
    if (my !== epoch) return;
    lobby?.setBusy(false);
    lobby?.setStatus('');
    lobby?.setError(`Could not join table ${code}: ${message(lastErr)}`);
  }

  function playAgain(mode: Mode) {
    if (mode.kind === 'ai') startAI(mode.level);
    else if (mode.kind === 'host') void host(mode.code);
    else void join(mode.code, config.rejoinAttempts ?? 8);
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
