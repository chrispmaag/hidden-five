// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { mountGame, type GameController } from '../../src/ui/game';
import { FakeSession, click, flush, makeView, q, seat, typeInto } from './fixtures';

let root: HTMLElement;
let game: GameController | null = null;
const callbacks = { backToLobby: vi.fn() };

beforeEach(() => {
  document.body.innerHTML = '';
  root = document.createElement('div');
  document.body.appendChild(root);
  callbacks.backToLobby.mockReset();
});
afterEach(() => {
  game?.dispose();
  game = null;
});

describe('mountGame flows', () => {
  it('shows a placeholder until the first view arrives', () => {
    const s = new FakeSession(null);
    game = mountGame(root, s, callbacks);
    expect(q(root, 'connecting')).not.toBeNull();
    s.emit(makeView());
    expect(q(root, 'table')).not.toBeNull();
  });

  it('pool tile -> Sort emits a sort intent', async () => {
    const s = new FakeSession(makeView({ phase: 'clue' }));
    game = mountGame(root, s, callbacks);
    click(root, 'pool-tile-50');
    expect(q(root, 'pool-tile-50')!.getAttribute('aria-pressed')).toBe('true');
    click(root, 'sort-btn');
    await flush();
    expect(s.intents).toEqual([{ type: 'sort', tile: 50 }]);
    // selection is cleared after acting
    expect(q(root, 'pool-tile-50')!.getAttribute('aria-pressed')).toBe('false');
  });

  it('pool tile -> my slot emits a compare intent', async () => {
    const s = new FakeSession(makeView({ phase: 'clue' }));
    game = mountGame(root, s, callbacks);
    click(root, 'pool-tile-12');
    expect((q(root, 'my-slot-2') as HTMLButtonElement).disabled).toBe(false);
    click(root, 'my-slot-2');
    await flush();
    expect(s.intents).toEqual([{ type: 'compare', tile: 12, slot: 2 }]);
  });

  it('clicking a selected pool tile again deselects it', () => {
    const s = new FakeSession(makeView({ phase: 'clue' }));
    game = mountGame(root, s, callbacks);
    click(root, 'pool-tile-12');
    click(root, 'pool-tile-12');
    expect((q(root, 'sort-btn') as HTMLButtonElement).disabled).toBe(true);
  });

  it('reveal emits the color intent', async () => {
    const s = new FakeSession(makeView());
    game = mountGame(root, s, callbacks);
    click(root, 'reveal-color-1');
    await flush();
    expect(s.intents).toEqual([{ type: 'reveal', color: 1 }]);
  });

  it('shows act() errors as a toast', async () => {
    const s = new FakeSession(makeView());
    s.nextResult = { ok: false, code: 'NOT_YOUR_TURN', error: 'It is not your turn.' };
    game = mountGame(root, s, callbacks);
    click(root, 'reveal-color-0');
    await flush();
    expect(q(root, 'toast')!.textContent).toContain('It is not your turn.');
    click(root, 'toast-close');
    expect(q(root, 'toast')).toBeNull();
  });

  it('manual crosses toggle and persist across view updates', () => {
    const s = new FakeSession(makeView());
    game = mountGame(root, s, callbacks);
    click(root, 'board-cell-7');
    expect(q(root, 'board-cell-7')!.classList.contains('crossed-manual')).toBe(true);
    s.emit(makeView({ turn: 5 }));
    expect(q(root, 'board-cell-7')!.classList.contains('crossed-manual')).toBe(true);
    click(root, 'board-cell-7');
    expect(q(root, 'board-cell-7')!.classList.contains('crossed-manual')).toBe(false);
    expect(q(root, 'board-cell-7')!.classList.contains('crossed-auto')).toBe(false);
  });

  it('notes persist across re-renders', () => {
    const s = new FakeSession(makeView());
    game = mountGame(root, s, callbacks);
    typeInto(root, 'note-1', '18');
    s.emit(makeView({ turn: 6 }));
    expect((q(root, 'note-1') as HTMLInputElement).value).toBe('18');
  });

  it('guess dialog is prefilled from notes and emits a guess intent, then hides', async () => {
    const s = new FakeSession(makeView({ current: 1 }));
    game = mountGame(root, s, callbacks);
    ['7', '18', '24', '35', '46'].forEach((v, i) => typeInto(root, `note-${i}`, v));
    click(root, 'guess-open');
    expect(q(root, 'guess-dialog')!.textContent).toContain('One chance only');
    expect((q(root, 'guess-input-0') as HTMLInputElement).value).toBe('7');
    expect((q(root, 'guess-input-4') as HTMLInputElement).value).toBe('46');
    typeInto(root, 'guess-input-2', '25');
    click(root, 'guess-submit');
    await flush();
    expect(s.intents).toEqual([{ type: 'guess', numbers: [7, 18, 25, 35, 46] }]);
    expect(q(root, 'guess-dialog')).toBeNull();
    s.emit(makeView({ current: 1, myGuessed: true, myEliminated: true }));
    expect(q(root, 'guess-open')).toBeNull();
    expect(q(root, 'guess-dialog')).toBeNull();
  });

  it('guess dialog validates input before sending', async () => {
    const s = new FakeSession(makeView());
    game = mountGame(root, s, callbacks);
    click(root, 'guess-open');
    typeInto(root, 'guess-input-0', '5');
    click(root, 'guess-submit');
    await flush();
    expect(s.intents).toEqual([]);
    expect(q(root, 'guess-error')!.textContent).toMatch(/five/i);
    // cancel closes it
    click(root, 'guess-cancel');
    expect(q(root, 'guess-dialog')).toBeNull();
  });

  it('keeps focus on the same control across re-renders', () => {
    const s = new FakeSession(makeView());
    game = mountGame(root, s, callbacks);
    (q(root, 'note-3') as HTMLInputElement).focus();
    s.emit(makeView({ turn: 9 }));
    expect(document.activeElement?.getAttribute('data-testid')).toBe('note-3');
  });

  it('handles disconnect and back to lobby', () => {
    const s = new FakeSession(makeView());
    game = mountGame(root, s, callbacks);
    s.status('disconnected');
    expect(q(root, 'disconnected')!.textContent).toContain('Connection lost');
    click(root, 'back-to-lobby');
    expect(callbacks.backToLobby).toHaveBeenCalledOnce();
  });

  it('host: Play again calls session.start() and a new game resets marks', () => {
    const s = new FakeSession(makeView(), { host: true, seats: [seat(0, 'Ada'), seat(1, 'Bob')] });
    game = mountGame(root, s, callbacks);
    click(root, 'board-cell-7');
    typeInto(root, 'note-0', '7');
    s.emit(
      makeView({
        phase: 'over',
        winner: 1,
        finalStands: [[7, 18, 24, 35, 46], [3, 9, 15, 22, 31]],
        log: [{ type: 'guess', turn: 5, player: 1, numbers: [3, 9, 15, 22, 31], correct: true }],
      }),
    );
    expect(q(root, 'game-over')!.textContent).toContain('You lose \u2014 Bob found their five');
    expect(q(root, 'waiting-host')).toBeNull();
    s.startResult = { ok: false, error: 'Cannot start now.' };
    click(root, 'play-again');
    expect(s.start).toHaveBeenCalledOnce();
    expect(q(root, 'toast')!.textContent).toContain('Cannot start now.');
    s.startResult = { ok: true };
    click(root, 'play-again');
    s.emit(makeView({ turn: 1, log: [] }));
    expect(q(root, 'game-over')).toBeNull();
    expect(q(root, 'board-cell-7')!.classList.contains('crossed-manual')).toBe(false);
    expect((q(root, 'note-0') as HTMLInputElement).value).toBe('');
  });

  it('guest: no Play again, waits for the host by name', () => {
    const view = makeView({ me: 1, myName: 'Bob', opponents: [{ ...makeView().opponents[0], id: 0, name: 'Ana' }] });
    const s = new FakeSession(view, { seats: [seat(0, 'Ana'), seat(1, 'Bob')] });
    game = mountGame(root, s, callbacks);
    s.emit({ ...view, phase: 'over', winner: 0, finalStands: [[3, 9, 15, 22, 31], [7, 18, 24, 35, 46]] });
    expect(q(root, 'play-again')).toBeNull();
    expect(q(root, 'waiting-host')!.textContent).toBe('Waiting for Ana to start a new game\u2026');
    expect(q(root, 'back-to-lobby')).not.toBeNull();
  });

  it('a session with start() is not host if the host seat is someone else', () => {
    const view = makeView({ me: 1, opponents: [{ ...makeView().opponents[0], id: 0, name: 'Ana' }], phase: 'over', winner: 0, finalStands: [[3, 9, 15, 22, 31], [7, 18, 24, 35, 46]] });
    const s = new FakeSession(view, { host: true, seats: [seat(0, 'Ana'), seat(1, 'Ada')] });
    game = mountGame(root, s, callbacks);
    expect(q(root, 'play-again')).toBeNull();
  });

  it('marks disconnected opponents from seats', () => {
    const s = new FakeSession(makeView(), { host: true, seats: [seat(0, 'Ada'), seat(1, 'Bob', { connected: false })] });
    game = mountGame(root, s, callbacks);
    expect(q(root, 'opp-disconnected-1')!.textContent).toBe('Disconnected');
    s.seats([seat(0, 'Ada'), seat(1, 'Bob')]);
    expect(q(root, 'opp-disconnected-1')).toBeNull();
  });

  it('dispose unsubscribes', () => {
    const s = new FakeSession(makeView());
    game = mountGame(root, s, callbacks);
    game.dispose();
    root.innerHTML = '';
    s.emit(makeView({ turn: 7 }));
    expect(q(root, 'table')).toBeNull();
  });
});
