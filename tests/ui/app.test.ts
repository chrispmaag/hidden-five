// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp, shareLink, type AppConfig, type SessionApi } from '../../src/ui/app';
import { FakeSession, click, flush, makeView, q, seat, typeInto } from './fixtures';

let root: HTMLElement;

function makeApi() {
  const sessions: FakeSession[] = [];
  const api = {
    startVsAI: vi.fn((opts: { name?: string }) => {
      const s = new FakeSession(makeView({ myName: opts.name ?? 'You' }), { host: true, seats: [seat(0, opts.name ?? 'You'), seat(1, 'Easy AI', { isAI: true, isHost: false })] });
      sessions.push(s);
      return s;
    }),
    hostOnline: vi.fn(async (opts: { name: string; code?: string }) => {
      const s = new FakeSession(null, { me: 0, status: 'waiting', host: true, seats: [seat(0, opts.name)] });
      sessions.push(s);
      return { code: opts.code ?? 'H0STX', session: s };
    }),
    joinOnline: vi.fn(async (opts: { name: string }) => {
      const s = new FakeSession(null, { me: 1, status: 'waiting', seats: [seat(0, 'Ana'), seat(1, opts.name)] });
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
  it('vs computer: starts with level, seed and name; Play again calls start()', () => {
    const { api, sessions } = makeApi();
    const app = createApp(root, api, baseConfig({ seed: 42 }));
    app.showLobby();
    typeInto(root, 'name-input', 'Ada');
    click(root, 'play-ai-hard');
    expect(api.startVsAI).toHaveBeenCalledWith({ level: 'hard', seed: 42, name: 'Ada' });
    expect(q(root, 'table')).not.toBeNull();
    expect(q(root, 'my-name')!.textContent).toBe('Ada');
    expect(app.session).toBe(sessions[0]);
    expect(app.latestView()?.turn).toBe(4);

    sessions[0].emit(makeView({ phase: 'over', winner: 0, finalStands: [[7, 18, 24, 35, 46], [3, 9, 15, 22, 31]] }));
    click(root, 'play-again');
    expect(sessions[0].start).toHaveBeenCalledOnce();
    expect(sessions[0].disposed).toBe(false);
    expect(api.startVsAI).toHaveBeenCalledTimes(1);
  });

  it('back to lobby disposes the session', () => {
    const { api, sessions } = makeApi();
    const app = createApp(root, api, baseConfig());
    app.showLobby();
    typeInto(root, 'name-input', 'Ada');
    click(root, 'play-ai-easy');
    sessions[0].emit(makeView({ phase: 'over', winner: 1, finalStands: [[7, 18, 24, 35, 46], [3, 9, 15, 22, 31]] }));
    click(root, 'back-to-lobby');
    expect(sessions[0].disposed).toBe(true);
    expect(q(root, 'lobby')).not.toBeNull();
    expect(app.session).toBeNull();
  });

  it('create table -> waiting room -> start -> table', async () => {
    const { api, sessions } = makeApi();
    createApp(root, api, baseConfig({ seed: 7 })).showLobby();
    typeInto(root, 'name-input', 'Ana');
    click(root, 'create-table');
    await flush();
    expect(api.hostOnline).toHaveBeenCalledWith({ name: 'Ana', seed: 7, kind: 'broadcast' });
    const s = sessions[0];
    expect(q(root, 'waiting-room')).not.toBeNull();
    expect(q(root, 'table-code')!.textContent).toBe('H0STX');
    expect(q(root, 'share-link')!.textContent).toBe('http://localhost:5199/?join=H0STX&net=broadcast');
    expect((q(root, 'start-game') as HTMLButtonElement).disabled).toBe(true);

    s.seats([seat(0, 'Ana'), seat(1, 'Ben')]);
    expect(q(root, 'seat-count')!.textContent).toBe('Seats: 2/4');
    s.startResult = { ok: false, error: 'Not enough players.' };
    click(root, 'start-game');
    expect(s.start).toHaveBeenCalledOnce();
    expect(q(root, 'start-error')!.textContent).toBe('Not enough players.');

    s.startResult = { ok: true };
    click(root, 'start-game');
    s.status('connected');
    expect(q(root, 'table')).toBeNull(); // no view yet
    s.emit(makeView({ myName: 'Ana' }));
    expect(q(root, 'table')).not.toBeNull();
    expect(q(root, 'my-name')!.textContent).toBe('Ana');
  });

  it('join -> guest waiting room -> table when the host starts', async () => {
    const { api, sessions } = makeApi();
    createApp(root, api, baseConfig({ kind: 'peer', joinCode: 'J01NX' })).showLobby();
    expect((q(root, 'join-code-input') as HTMLInputElement).value).toBe('J01NX');
    typeInto(root, 'name-input', 'Ben');
    click(root, 'join-table');
    await flush();
    expect(api.joinOnline).toHaveBeenCalledWith({ code: 'J01NX', name: 'Ben', kind: 'peer' });
    expect(q(root, 'start-game')).toBeNull();
    expect(q(root, 'waiting-host')!.textContent).toContain('Waiting for Ana to start');
    expect(q(root, 'share-link')!.textContent).toBe('http://localhost:5199/?join=J01NX');

    const s = sessions[0];
    s.emit(makeView({ me: 1, myName: 'Ben', current: 0, opponents: [{ ...makeView().opponents[0], id: 0, name: 'Ana' }] }));
    expect(q(root, 'table')).toBeNull(); // still 'waiting'
    s.status('connected');
    expect(q(root, 'table')!.getAttribute('data-my-turn')).toBe('false');
    expect(q(root, 'status')!.textContent).toContain("Ana's turn…");
  });

  it('leave from the waiting room disposes the session', async () => {
    const { api, sessions } = makeApi();
    createApp(root, api, baseConfig()).showLobby();
    typeInto(root, 'name-input', 'Ana');
    click(root, 'create-table');
    await flush();
    click(root, 'leave-table');
    expect(sessions[0].disposed).toBe(true);
    expect(q(root, 'lobby')).not.toBeNull();
  });

  it('join failure shows an error in the lobby', async () => {
    const { api } = makeApi();
    api.joinOnline.mockImplementationOnce(async () => {
      throw new Error('table is full');
    });
    createApp(root, api, baseConfig()).showLobby();
    typeInto(root, 'name-input', 'Ben');
    typeInto(root, 'join-code-input', 'NOPEX');
    click(root, 'join-table');
    await flush();
    await flush();
    expect(q(root, 'lobby-error')!.textContent).toContain('table is full');
    expect((q(root, 'join-table') as HTMLButtonElement).disabled).toBe(false);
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
