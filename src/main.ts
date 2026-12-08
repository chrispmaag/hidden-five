import './styles.css';
import type { GameSession, GameState, PlayerView, TransportKind } from './engine/types';
import { hostOnline, joinOnline, startVsAI } from './net/session';
import { createApp } from './ui/app';

declare global {
  interface Window {
    __hf?: {
      readonly session: GameSession | null;
      view(): PlayerView | null;
      state(): GameState | null;
    };
  }
}

const params = new URLSearchParams(location.search);
const seedRaw = params.get('seed');
const seed = seedRaw !== null && /^-?\d+$/.test(seedRaw.trim()) ? Number(seedRaw) : undefined;
const kind: TransportKind = params.get('net') === 'broadcast' ? 'broadcast' : 'peer';

let storage: Storage | null = null;
try {
  storage = window.localStorage;
} catch {
  storage = null;
}

const root = document.getElementById('app') ?? document.body;

const app = createApp(
  root,
  { startVsAI, hostOnline, joinOnline },
  {
    seed,
    kind,
    joinCode: params.get('join'),
    shareBase: location.origin + location.pathname,
    storage,
  },
);
app.showLobby();

if (params.get('debug') === '1') {
  window.__hf = {
    get session() {
      return app.session;
    },
    view: () => app.latestView(),
    state: () => app.session?.debugState?.() ?? null,
  };
}
