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

/**
 * For each color (index = Color), the only number still open on my tracker
 * (not auto-crossed, not manually crossed), or null if 0 or 2+ are open.
 */
export function lastOptionsByColor(view: PlayerView, manual: ReadonlySet<number>): (number | null)[] {
  const auto = visibleNumbers(view);
  return COLORS.map((c) => {
    const open = numbersOfColor(c).filter((n) => !auto.has(n) && !manual.has(n));
    return open.length === 1 ? open[0] : null;
  });
}

/**
 * Auto-fill note boxes from last options. Slot i takes the last option of
 * its color (view.myStandColors[i]) if the box is empty or was auto-filled;
 * an auto-filled box is cleared when its row no longer has exactly one open
 * cell. Typed values are never touched. Mutates `ui`.
 */
export function syncAutoNotes(view: PlayerView, ui: UiState): void {
  const lasts = lastOptionsByColor(view, ui.manual);
  for (let i = 0; i < ui.notes.length; i++) {
    const c = view.myStandColors[i];
    const last = c === undefined ? null : lasts[c];
    if (last !== null) {
      if (ui.noteAuto[i] || ui.notes[i].trim() === '') {
        ui.notes[i] = String(last);
        ui.noteAuto[i] = true;
      }
    } else if (ui.noteAuto[i]) {
      ui.notes[i] = '';
      ui.noteAuto[i] = false;
    }
  }
}

/** The working-guess note boxes: 5 inputs in ascending order. */
export function renderNotes(view: PlayerView, ui: UiState, handlers: TableHandlers): HTMLElement {
  const row = h('div', { class: 'notes', role: 'group', 'aria-label': 'My five: working guess, ascending' });
  for (let i = 0; i < ui.notes.length; i++) {
    if (i > 0) row.appendChild(h('span', { class: 'notes-arrow', 'aria-hidden': 'true', text: '<' }));
    const c = view.myStandColors[i];
    const isAuto = !!ui.noteAuto[i] && ui.notes[i] !== '';
    const label = `Note for slot ${i + 1}${c === undefined ? '' : ` (${colorName(c)})`}`;
    const input = h('input', {
      type: 'text',
      inputmode: 'numeric',
      maxlength: 2,
      autocomplete: 'off',
      class: `${c === undefined ? 'note' : `note nc${c}`}${isAuto ? ' is-auto' : ''}`,
      testid: `note-${i}`,
      'data-auto': isAuto ? 'true' : undefined,
      title: isAuto ? 'Filled in: only remaining option' : undefined,
      'aria-label': isAuto ? `${label}, filled in automatically: only remaining option` : label,
      placeholder: '\u00b7',
    });
    input.value = ui.notes[i];
    const marker = isAuto ? h('span', { class: 'note-auto', 'aria-hidden': 'true', text: 'auto' }) : null;
    input.addEventListener('input', () => {
      // Editing an auto-filled box makes it the player's own.
      input.removeAttribute('data-auto');
      input.removeAttribute('title');
      input.classList.remove('is-auto');
      input.setAttribute('aria-label', label);
      marker?.remove();
      handlers.setNote(i, input.value);
    });
    row.appendChild(h('span', { class: 'note-wrap' }, input, marker));
  }
  return row;
}

/** 5 rows (one per color) × 12 numbers. Auto-crossed cells are visible numbers. */
export function renderBoard(view: PlayerView, ui: UiState, handlers: TableHandlers): HTMLElement {
  const auto = visibleNumbers(view);
  const lasts = lastOptionsByColor(view, ui.manual);
  const grid = h('div', { class: 'board', role: 'group', 'aria-label': 'Deduction board: click a number to cross it out' });
  for (const c of COLORS) {
    const row = h('div', { class: `board-row br${c}`, role: 'group', 'aria-label': `${colorName(c)} numbers` });
    row.appendChild(
      h('div', { class: `board-head c${c}`, title: colorName(c) }, glyph(c)),
    );
    const nums = numbersOfColor(c);
    const last = lasts[c];
    for (const n of nums) {
      const isAuto = auto.has(n);
      const isManual = !isAuto && ui.manual.has(n);
      const isLast = n === last;
      const state = isAuto ? 'seen on the table' : isManual ? 'crossed out' : isLast ? 'possible, only remaining option' : 'possible';
      const cell = h(
        'button',
        {
          type: 'button',
          class: `board-cell bc${colorOf(n)}${isAuto ? ' crossed-auto' : ''}${isManual ? ' crossed-manual' : ''}${!isAuto && !isManual ? ' is-open' : ''}${isLast ? ' last-option' : ''}`,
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
