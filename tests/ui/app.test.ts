// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, shareLink, type AppConfig, type SessionApi } from '../../src/ui/app';
import { FakeSession, click, flush, makeView, q, typeInto } from './fixtures';

let root: HTMLElement;

function makeApi() {
  const sessions: FakeSession[] = [];
  const api = {
    startVsAI: vi.fn(() => {
      const s = new FakeSession(makeView());
      sessions.push(s);
      return s;
    }),
    hostOnline: vi.fn(async (opts: { code?: string }) => {
      const s = new FakeSession(null);
      sessions.push(s);
      return { code: opts.code ?? 'H0ST', session: s };
    }),
    joinOnline: vi.fn(async () => {
      const s = new FakeSession(makeView({ me: 1 as const, current: 0 }));
      sessions.push(s);
      return s;
    }),
  };
  return { api: api as unknown as SessionApi & typeof api, sessions };
}

const baseConfig = (over: Partial<AppConfig> = {}): AppConfig => ({
  kind: 'broadcast',
  shareBase: 'http://localhost:5199/',
  storage: null,
  rejoinDelayMs: 0,
  ...over,
});

beforeEach(() => {
  document.body.innerHTML = '';
  root = document.createElement('div');
  document.body.appendChild(root);
});

describe('shareLink', () => {
  it('adds &net=broadcast only for broadcast', () => {
    expect(shareLink('https://x.io/hf/', 'AB', 'peer')).toBe('https://x.io/hf/?join=AB');
    expect(shareLink('https://x.io/hf/', 'AB', 'broadcast')).toBe('https://x.io/hf/?join=AB&net=broadcast');
  });
});

describe('app flows', () => {
  it('vs computer: starts a session with level, seed and name; play again reuses the mode', () => {
    const { api, sessions } = makeApi();
    const app = createApp(root, api, baseConfig({ seed: 42 }));
    app.showLobby();
    typeInto(root, 'name-input', 'Ada');
    click(root, 'play-ai-hard');
    expect(api.startVsAI).toHaveBeenCalledWith({ level: 'hard', seed: 42, name: 'Ada' });
    expect(q(root, 'table')).not.toBeNull();
    expect(app.session).toBe(sessions[0]);
    expect(app.latestView()?.turn).toBe(4);

    sessions[0].emit(makeView({ phase: 'over', winner: 0, finalStands: [[7, 18, 24, 35, 46], [3, 9, 15, 22, 31]] }));
    click(root, 'play-again');
    expect(sessions[0].disposed).toBe(true);
    expect(api.startVsAI).toHaveBeenCalledTimes(2);
    expect(api.startVsAI).toHaveBeenLastCalledWith({ level: 'hard', seed: 42, name: 'Ada' });
  });

  it('back to lobby disposes the session', () => {
    const { api, sessions } = makeApi();
    const app = createApp(root, api, baseConfig());
    app.showLobby();
    click(root, 'play-ai-easy');
    sessions[0].emit(makeView({ phase: 'over', winner: 1, finalStands: [[7, 18, 24, 35, 46], [3, 9, 15, 22, 31]] }));
    click(root, 'back-to-lobby');
    expect(sessions[0].disposed).toBe(true);
    expect(q(root, 'lobby')).not.toBeNull();
    expect(app.session).toBeNull();
  });

  it('create table shows code + link and waits for "connected"', async () => {
    const { api, sessions } = makeApi();
    createApp(root, api, baseConfig({ seed: 7 })).showLobby();
    typeInto(root, 'name-input', 'Host');
    click(root, 'create-table');
    await flush();
    expect(api.hostOnline).toHaveBeenCalledWith({ name: 'Host', seed: 7, kind: 'broadcast', code: undefined });
    expect(q(root, 'table-code')!.textContent).toBe('H0ST');
    expect(q(root, 'share-link')!.textContent).toBe('http://localhost:5199/?join=H0ST&net=broadcast');
    expect(q(root, 'waiting')!.textContent).toContain('Waiting for opponent');
    expect(q(root, 'table')).toBeNull();

    sessions[0].status('connected');
    expect(q(root, 'connecting')).not.toBeNull();
    sessions[0].emit(makeView());
    expect(q(root, 'table')).not.toBeNull();
  });

  it('cancel hosting disposes the waiting session', async () => {
    const { api, sessions } = makeApi();
    createApp(root, api, baseConfig()).showLobby();
    click(root, 'create-table');
    await flush();
    click(root, 'cancel-hosting');
    expect(sessions[0].disposed).toBe(true);
    expect(q(root, 'hosting')!.hidden).toBe(true);
  });

  it('join table calls joinOnline and shows the table', async () => {
    const { api } = makeApi();
    createApp(root, api, baseConfig({ kind: 'peer', joinCode: 'J01N' })).showLobby();
    expect((q(root, 'join-code-input') as HTMLInputElement).value).toBe('J01N');
    typeInto(root, 'name-input', 'Guest');
    click(root, 'join-table');
    await flush();
    expect(api.joinOnline).toHaveBeenCalledWith({ code: 'J01N', name: 'Guest', kind: 'peer' });
    expect(q(root, 'table')!.getAttribute('data-my-turn')).toBe('false');
  });

  it('join failure shows an error in the lobby', async () => {
    const { api } = makeApi();
    api.joinOnline.mockImplementationOnce(async () => {
      throw new Error('no such table');
    });
    createApp(root, api, baseConfig()).showLobby();
    typeInto(root, 'join-code-input', 'NOPE');
    click(root, 'join-table');
    await flush();
    await flush();
    expect(q(root, 'lobby-error')!.textContent).toContain('no such table');
    expect((q(root, 'join-table') as HTMLButtonElement).disabled).toBe(false);
  });

  it('online play again re-hosts with the same code', async () => {
    const { api, sessions } = makeApi();
    createApp(root, api, baseConfig()).showLobby();
    click(root, 'create-table');
    await flush();
    sessions[0].status('connected');
    sessions[0].emit(makeView({ phase: 'over', winner: 0, finalStands: [[7, 18, 24, 35, 46], [3, 9, 15, 22, 31]] }));
    click(root, 'play-again');
    await flush();
    expect(sessions[0].disposed).toBe(true);
    expect(api.hostOnline).toHaveBeenLastCalledWith(expect.objectContaining({ code: 'H0ST' }));
    expect(q(root, 'table-code')!.textContent).toBe('H0ST');
  });

  it('remembers the player name in storage', () => {
    const store = new Map<string, string>();
    const storage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) };
    const { api } = makeApi();
    const app = createApp(root, api, baseConfig({ storage }));
    app.showLobby();
    typeInto(root, 'name-input', 'Mira');
    click(root, 'play-ai-easy');
    app.showLobby();
    expect((q(root, 'name-input') as HTMLInputElement).value).toBe('Mira');
  });
});
