import { COLORS, type PlayerView } from '../engine/types';
import { h } from './dom';
import type { TableHandlers, UiState } from './state';
import { colorName, colorOf, dotsOf, glyph, numbersOfColor } from './tile';

/**
 * Every number currently visible to me: opponents' stands, the pool and
 * every clue tile on the table. None of these can be in my own stand.
 */
export function visibleNumbers(view: PlayerView): Set<number> {
  const seen = new Set<number>();
  for (const opp of view.opponents) {
    opp.stand.forEach((n) => seen.add(n));
    opp.clues.forEach((c) => seen.add(c.tile));
  }
  view.pool.forEach((n) => seen.add(n));
  view.myClues.forEach((c) => seen.add(c.tile));
  return seen;
}

/** The working-guess note boxes: 5 inputs in ascending order. */
export function renderNotes(view: PlayerView, ui: UiState, handlers: TableHandlers): HTMLElement {
  const row = h('div', { class: 'notes', role: 'group', 'aria-label': 'My five: working guess, ascending' });
  for (let i = 0; i < ui.notes.length; i++) {
    if (i > 0) row.appendChild(h('span', { class: 'notes-arrow', 'aria-hidden': 'true', text: '<' }));
    const c = view.myStandColors[i];
    const input = h('input', {
      type: 'text',
      inputmode: 'numeric',
      maxlength: 2,
      autocomplete: 'off',
      class: c === undefined ? 'note' : `note nc${c}`,
      testid: `note-${i}`,
      'aria-label': `Note for slot ${i + 1}${c === undefined ? '' : ` (${colorName(c)})`}`,
      placeholder: '·',
    });
    input.value = ui.notes[i];
    input.addEventListener('input', () => handlers.setNote(i, input.value));
    row.appendChild(input);
  }
  return row;
}

/** 5 rows (one per color) × 12 numbers. Auto-crossed cells are visible numbers. */
export function renderBoard(view: PlayerView, ui: UiState, handlers: TableHandlers): HTMLElement {
  const auto = visibleNumbers(view);
  const grid = h('div', { class: 'board', role: 'group', 'aria-label': 'Deduction board: click a number to cross it out' });
  for (const c of COLORS) {
    const row = h('div', { class: `board-row br${c}`, role: 'group', 'aria-label': `${colorName(c)} numbers` });
    row.appendChild(
      h('div', { class: `board-head c${c}`, title: colorName(c) }, glyph(c)),
    );
    const nums = numbersOfColor(c);
    const remaining = nums.filter((n) => !auto.has(n) && !ui.manual.has(n));
    const last = remaining.length === 1 ? remaining[0] : null;
    for (const n of nums) {
      const isAuto = auto.has(n);
      const isManual = !isAuto && ui.manual.has(n);
      const isLast = n === last;
      const state = isAuto ? 'seen on the table' : isManual ? 'crossed out' : isLast ? 'possible, only remaining option' : 'possible';
      const cell = h(
        'button',
        {
          type: 'button',
          class: `board-cell bc${colorOf(n)}${isAuto ? ' crossed-auto' : ''}${isManual ? ' crossed-manual' : ''}${isLast ? ' last-option' : ''}`,
          testid: `board-cell-${n}`,
          'data-last-option': isLast ? 'true' : undefined,
          'aria-label': `${n} (${dotsOf(n)} dot${dotsOf(n) === 1 ? '' : 's'}): ${state}`,
          'aria-pressed': isAuto || isManual ? 'true' : 'false',
          'aria-disabled': isAuto ? 'true' : undefined,
          title: isAuto ? 'Visible on the table' : isLast ? 'Only remaining option in this row' : 'Click to cross out',
          onclick: () => {
            if (!isAuto) handlers.toggleCross(n);
          },
        },
        h('span', { class: 'cell-num', text: n }),
        h('span', { class: 'cell-dots', 'aria-hidden': 'true', text: '•'.repeat(dotsOf(n)) }),
      );
      row.appendChild(cell);
    }
    grid.appendChild(row);
  }
  return grid;
}
