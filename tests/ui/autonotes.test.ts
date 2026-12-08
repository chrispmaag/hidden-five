// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { lastOptionsByColor, syncAutoNotes } from '../../src/ui/board';
import { mountGame, type GameController } from '../../src/ui/game';
import { createUiState } from '../../src/ui/state';
import { renderTable } from '../../src/ui/table';
import { numbersOfColor } from '../../src/ui/tile';
import { FakeSession, click, makeHandlers, makeView, q, typeInto } from './fixtures';

let root: HTMLElement;
let game: GameController | null = null;
beforeEach(() => {
  document.body.innerHTML = '';
  root = document.createElement('div');
  document.body.appendChild(root);
});
afterEach(() => {
  game?.dispose();
  game = null;
});

// makeView(): myStandColors = [purple, blue, red, yellow, green].
// Purple row: 2 7 12 17 22 27 32 37 42 47 52 57; visible: 12 22 27 57.
const PURPLE_TO_CROSS = [2, 17, 32, 37, 42, 47, 52]; // leaves 7 open
const note = (i: number) => q(root, `note-${i}`) as HTMLInputElement;
const mount = (view = makeView()) => {
  const s = new FakeSession(view);
  game = mountGame(root, s, { backToLobby: vi.fn() });
  return s;
};

describe('auto-fill of "My five" from the last option', () => {
  it('fills the slot of that color when a row reaches 1 open cell by manual crosses', () => {
    mount();
    for (const n of PURPLE_TO_CROSS.slice(0, -1)) click(root, `board-cell-${n}`);
    expect(note(0).value).toBe('');
    expect(note(0).hasAttribute('data-auto')).toBe(false);
    click(root, 'board-cell-52');
    expect(note(0).value).toBe('7');
    expect(note(0).getAttribute('data-auto')).toBe('true');
    expect(note(0).classList.contains('is-auto')).toBe(true);
    expect(note(0).title).toBe('Filled in: only remaining option');
    expect(note(0).parentElement!.textContent).toContain('auto');
    // other slots untouched
    for (const i of [1, 2, 3, 4]) expect(note(i).value).toBe('');
  });

  it('fills through auto-crosses when new tiles become visible', () => {
    const s = mount();
    // Blue row (slot 1): make everything but 18 visible.
    const blue = numbersOfColor(2).filter((n) => n !== 18);
    s.emit(makeView({ pool: [...makeView().pool, ...blue.filter((n) => n !== 3 && n !== 33)] }));
    expect(note(1).value).toBe('18');
    expect(note(1).getAttribute('data-auto')).toBe('true');
  });

  it('never overwrites a typed value', () => {
    mount();
    typeInto(root, 'note-0', '9');
    for (const n of PURPLE_TO_CROSS) click(root, `board-cell-${n}`);
    expect(note(0).value).toBe('9');
    expect(note(0).hasAttribute('data-auto')).toBe(false);
    click(root, 'board-cell-52'); // reopen
    expect(note(0).value).toBe('9');
  });

  it('clears an auto value when the row reopens', () => {
    mount();
    for (const n of PURPLE_TO_CROSS) click(root, `board-cell-${n}`);
    expect(note(0).value).toBe('7');
    click(root, 'board-cell-52'); // 2 open again
    expect(note(0).value).toBe('');
    expect(note(0).hasAttribute('data-auto')).toBe(false);
    click(root, 'board-cell-52');
    expect(note(0).value).toBe('7');
    click(root, 'board-cell-7'); // 0 open
    expect(note(0).value).toBe('');
  });

  it('editing an auto value makes it the player’s own', () => {
    mount();
    for (const n of PURPLE_TO_CROSS) click(root, `board-cell-${n}`);
    typeInto(root, 'note-0', '17');
    expect(note(0).hasAttribute('data-auto')).toBe(false);
    expect(note(0).classList.contains('is-auto')).toBe(false);
    click(root, 'board-cell-52'); // reopen: typed value stays
    expect(note(0).value).toBe('17');
    expect(note(0).hasAttribute('data-auto')).toBe(false);
  });

  it('chooses the slot by color', () => {
    // Purple is slot 1 here.
    mount(makeView({ myStandColors: [0, 1, 2, 3, 4] }));
    for (const n of PURPLE_TO_CROSS) click(root, `board-cell-${n}`);
    expect(note(0).value).toBe('');
    expect(note(1).value).toBe('7');
    expect(note(1).getAttribute('data-auto')).toBe('true');
  });

  it('flows into the guess dialog', () => {
    mount(makeView({ current: 1 }));
    for (const n of PURPLE_TO_CROSS) click(root, `board-cell-${n}`);
    click(root, 'guess-open');
    expect((q(root, 'guess-input-0') as HTMLInputElement).value).toBe('7');
  });

  it('is reset on a new game', () => {
    const s = mount();
    for (const n of PURPLE_TO_CROSS) click(root, `board-cell-${n}`);
    expect(note(0).value).toBe('7');
    s.emit(makeView({ phase: 'over', winner: 1, finalStands: [[7, 18, 24, 35, 46], [3, 9, 15, 22, 31]] }));
    s.emit(makeView({ turn: 1, log: [] }));
    expect(note(0).value).toBe('');
    expect(note(0).hasAttribute('data-auto')).toBe(false);
  });

  it('syncAutoNotes / lastOptionsByColor work on plain state', () => {
    const view = makeView();
    const ui = createUiState();
    PURPLE_TO_CROSS.forEach((n) => ui.manual.add(n));
    expect(lastOptionsByColor(view, ui.manual)[1]).toBe(7);
    syncAutoNotes(view, ui);
    expect(ui.notes).toEqual(['7', '', '', '', '']);
    expect(ui.noteAuto).toEqual([true, false, false, false, false]);
    ui.manual.delete(52);
    syncAutoNotes(view, ui);
    expect(ui.notes[0]).toBe('');
    expect(ui.noteAuto[0]).toBe(false);
  });
});

describe('open vs crossed cells', () => {
  it('marks open cells is-open and crossed cells not', () => {
    const ui = createUiState();
    ui.manual.add(2);
    renderTable(root, makeView(), ui, makeHandlers());
    const cls = (n: number) => q(root, `board-cell-${n}`)!.classList;
    expect(cls(7).contains('is-open')).toBe(true); // open
    expect(cls(3).contains('crossed-auto')).toBe(true); // visible
    expect(cls(3).contains('is-open')).toBe(false);
    expect(cls(2).contains('crossed-manual')).toBe(true);
    expect(cls(2).contains('is-open')).toBe(false);
    const open = root.querySelectorAll('.board-cell.is-open').length;
    const crossed = root.querySelectorAll('.board-cell.crossed-auto, .board-cell.crossed-manual').length;
    expect(open + crossed).toBe(60);
    expect(root.querySelectorAll('.is-open.crossed-auto, .is-open.crossed-manual').length).toBe(0);
  });

  it('a last-option cell is open too', () => {
    const ui = createUiState();
    PURPLE_TO_CROSS.forEach((n) => ui.manual.add(n));
    renderTable(root, makeView(), ui, makeHandlers());
    const cell = q(root, 'board-cell-7')!;
    expect(cell.classList.contains('is-open')).toBe(true);
    expect(cell.classList.contains('last-option')).toBe(true);
  });

  it('legend explains all four states', () => {
    renderTable(root, makeView(), createUiState(), makeHandlers());
    const legend = root.querySelector('.legend')!.textContent!;
    for (const t of ['still possible', 'only option left', 'seen on the table', 'crossed by you']) expect(legend).toContain(t);
  });
});
