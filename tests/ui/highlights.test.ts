// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LogEntry, PlayerView } from '../../src/engine/types';
import { DOC_TITLE, DOC_TITLE_MY_TURN, newestPoolTile } from '../../src/ui/format';
import { mountGame, type GameController } from '../../src/ui/game';
import { createUiState } from '../../src/ui/state';
import { renderTable } from '../../src/ui/table';
import { numbersOfColor } from '../../src/ui/tile';
import { FakeSession, click, makeHandlers, makeView, makeView4, q } from './fixtures';

let root: HTMLElement;
let game: GameController | null = null;
beforeEach(() => {
  document.body.innerHTML = '';
  document.title = DOC_TITLE;
  root = document.createElement('div');
  document.body.appendChild(root);
});
afterEach(() => {
  game?.dispose();
  game = null;
});

const render = (view: PlayerView) => renderTable(root, view, createUiState(), makeHandlers());
const newTiles = () => [...root.querySelectorAll('[data-new="true"]')].map((el) => el.getAttribute('data-testid'));

describe('newest pool tile', () => {
  it('nothing is highlighted before any reveal', () => {
    const view = makeView({ log: [], pool: [12, 27, 50] });
    expect(newestPoolTile(view)).toBeNull();
    render(view);
    expect(newTiles()).toEqual([]);
    expect(root.querySelector('.is-new')).toBeNull();
  });

  it('highlights the tile of the latest reveal for every player', () => {
    // fixture log: last reveal is 27 (by Bob), still in the pool
    render(makeView());
    expect(newTiles()).toEqual(['pool-tile-27']);
    const tile = q(root, 'pool-tile-27')!;
    expect(tile.classList.contains('is-new')).toBe(true);
    expect(tile.getAttribute('aria-label')).toMatch(/newest/);
    expect(tile.textContent).toContain('New');
    expect(q(root, 'pool-tile-12')!.getAttribute('aria-label')).not.toMatch(/newest/);
    // also shown when it is not my turn
    render(makeView({ current: 1 }));
    expect(newTiles()).toEqual(['pool-tile-27']);
  });

  it('moves to the next revealed tile', () => {
    const base = makeView();
    const log: LogEntry[] = [...base.log, { type: 'reveal', turn: 4, player: 0, tile: 50 }];
    render(makeView({ log }));
    expect(newTiles()).toEqual(['pool-tile-50']);
  });

  it('disappears once the tile is used for a clue', () => {
    const base = makeView();
    const log: LogEntry[] = [...base.log, { type: 'reveal', turn: 4, player: 0, tile: 50 }, { type: 'sort', turn: 4, player: 0, tile: 50, notch: 5 }];
    render(makeView({ log, pool: [12, 27] }));
    expect(newTiles()).toEqual([]);
  });

  it('pops in once per new tile, not on every re-render', () => {
    const s = new FakeSession(makeView({ log: [], pool: [12] }));
    game = mountGame(root, s, { backToLobby: vi.fn() });
    expect(root.querySelector('.pop-in')).toBeNull();
    s.emit(makeView({ pool: [12, 27], log: [{ type: 'reveal', turn: 1, player: 0, tile: 27 }], phase: 'clue' }));
    expect(q(root, 'pool-tile-27')!.classList.contains('pop-in')).toBe(true);
    click(root, 'board-cell-7'); // unrelated re-render
    expect(root.querySelector('.pop-in')).toBeNull();
    expect(q(root, 'pool-tile-27')!.classList.contains('is-new')).toBe(true);
  });
});

describe('your turn', () => {
  it('shows a your-turn banner with the step instruction on my turn', () => {
    render(makeView({ phase: 'reveal' }));
    const banner = q(root, 'your-turn-banner')!;
    expect(banner.textContent).toBe('Your turn');
    expect(q(root, 'status')!.classList.contains('status-mine')).toBe(true);
    expect(q(root, 'status')!.textContent).toContain('Reveal a tile: pick a color');
    expect(root.querySelector('.reveal-row')!.classList.contains('is-active')).toBe(true);
    expect(root.querySelector('.pool-tiles')!.classList.contains('is-active')).toBe(false);
    expect(root.querySelector('.area-mine')!.classList.contains('is-my-turn')).toBe(true);
    expect(root.querySelector('.area-pool')!.classList.contains('is-my-turn')).toBe(true);
    expect(q(root, 'table')!.getAttribute('data-my-turn')).toBe('true');
  });

  it('emphasizes the pool tiles during the clue step', () => {
    render(makeView({ phase: 'clue' }));
    expect(root.querySelector('.pool-tiles')!.classList.contains('is-active')).toBe(true);
    expect(root.querySelector('.reveal-row')!.classList.contains('is-active')).toBe(false);
  });

  it("opponent's turn: no banner, no emphasis", () => {
    render(makeView({ current: 1, phase: 'reveal' }));
    expect(q(root, 'your-turn-banner')).toBeNull();
    expect(q(root, 'status')!.classList.contains('status-mine')).toBe(false);
    expect(root.querySelector('.is-my-turn')).toBeNull();
    expect(root.querySelector('.is-active')).toBeNull();
    render(makeView4());
    expect(q(root, 'your-turn-banner')).toBeNull();
  });

  it('mustGuess is a distinct emphasis', () => {
    render(makeView({ phase: 'mustGuess', pool: [], supplyCount: 0, supplyCountByColor: [0, 0, 0, 0, 0] }));
    expect(q(root, 'your-turn-banner')).not.toBeNull();
    expect(q(root, 'status')!.classList.contains('status-must')).toBe(true);
    expect(q(root, 'table')!.classList.contains('turn-mustGuess')).toBe(true);
  });

  it('toggles document.title and pulses once when the turn becomes mine', () => {
    const s = new FakeSession(makeView({ current: 1 }));
    game = mountGame(root, s, { backToLobby: vi.fn() });
    expect(document.title).toBe(DOC_TITLE);
    expect(q(root, 'table')!.classList.contains('turn-start')).toBe(false);

    s.emit(makeView({ current: 0, phase: 'reveal' }));
    expect(document.title).toBe(DOC_TITLE_MY_TURN);
    expect(document.title).toBe('● Your turn — Hidden Five');
    expect(q(root, 'table')!.classList.contains('turn-start')).toBe(true);

    // still my turn (next step): no new pulse
    s.emit(makeView({ current: 0, phase: 'clue' }));
    expect(q(root, 'table')!.classList.contains('turn-start')).toBe(false);
    expect(document.title).toBe(DOC_TITLE_MY_TURN);

    s.emit(makeView({ current: 1, phase: 'reveal' }));
    expect(document.title).toBe(DOC_TITLE);

    s.emit(makeView({ current: 0 }));
    expect(document.title).toBe(DOC_TITLE_MY_TURN);
    game.dispose();
    game = null;
    expect(document.title).toBe(DOC_TITLE);
  });

  it('title is reset when the game is over', () => {
    const s = new FakeSession(makeView());
    game = mountGame(root, s, { backToLobby: vi.fn() });
    expect(document.title).toBe(DOC_TITLE_MY_TURN);
    s.emit(makeView({ phase: 'over', winner: 1, finalStands: [[7, 18, 24, 35, 46], [3, 9, 15, 22, 31]] }));
    expect(document.title).toBe(DOC_TITLE);
  });
});

describe('last remaining option', () => {
  const lastCells = () => [...root.querySelectorAll('[data-last-option="true"]')].map((el) => el.getAttribute('data-testid'));

  it('appears when auto-crosses leave exactly one cell in a row', () => {
    // Blue row (color 2): 3 8 13 18 23 28 33 38 43 48 53 58. Make all but 18 visible.
    const blue = numbersOfColor(2).filter((n) => n !== 18);
    const view = makeView({ pool: blue, myClues: [], opponents: [{ ...makeView().opponents[0], stand: [], clues: [] }] });
    render(view);
    expect(lastCells()).toEqual(['board-cell-18']);
    const cell = q(root, 'board-cell-18')!;
    expect(cell.classList.contains('last-option')).toBe(true);
    expect(cell.classList.contains('crossed-auto')).toBe(false);
    expect(cell.getAttribute('aria-label')).toMatch(/only remaining option/);
  });

  it('appears and disappears as manual crosses are toggled', () => {
    const s = new FakeSession(makeView());
    game = mountGame(root, s, { backToLobby: vi.fn() });
    // Purple row (color 1): 2 7 12 17 22 27 32 37 42 47 52 57; visible: 12, 22, 27, 57.
    expect(lastCells()).toEqual([]);
    for (const n of [2, 17, 32, 37, 42, 47, 52]) click(root, `board-cell-${n}`);
    expect(lastCells()).toEqual(['board-cell-7']);
    click(root, 'board-cell-52'); // un-cross: 2 remain
    expect(lastCells()).toEqual([]);
    expect(q(root, 'board-cell-7')!.classList.contains('last-option')).toBe(false);
    click(root, 'board-cell-52');
    expect(lastCells()).toEqual(['board-cell-7']);
    click(root, 'board-cell-7'); // 0 remain
    expect(lastCells()).toEqual([]);
    expect(q(root, 'board-cell-7')!.classList.contains('crossed-manual')).toBe(true);
  });

  it('updates when new tiles become visible', () => {
    const s = new FakeSession(makeView());
    game = mountGame(root, s, { backToLobby: vi.fn() });
    for (const n of [2, 17, 32, 37, 42, 47]) click(root, `board-cell-${n}`);
    expect(lastCells()).toEqual([]); // 7 and 52 remain
    s.emit(makeView({ pool: [...makeView().pool, 52] }));
    expect(lastCells()).toEqual(['board-cell-7']);
  });

  it('rows with 2+ remaining cells get nothing', () => {
    render(makeView());
    expect(lastCells()).toEqual([]);
    expect(root.querySelector('.last-option')).toBeNull();
  });
});
