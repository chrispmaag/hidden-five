import type { PlayerView } from '../engine/types';
import { h } from './dom';
import type { TableHandlers, UiState } from './state';
import { colorName } from './tile';

/** Modal dialog to submit the single guess. */
export function renderGuessDialog(view: PlayerView, ui: UiState, handlers: TableHandlers): HTMLElement {
  const inputs = ui.guessDraft.map((value, i) => {
    const c = view.myStandColors[i];
    const input = h('input', {
      type: 'text',
      inputmode: 'numeric',
      maxlength: 2,
      autocomplete: 'off',
      class: c === undefined ? 'note' : `note nc${c}`,
      testid: `guess-input-${i}`,
      'aria-label': `Slot ${i + 1}${c === undefined ? '' : ` (${colorName(c)})`}`,
    });
    input.value = value;
    input.addEventListener('input', () => handlers.setGuessDraft(i, input.value));
    return input;
  });

  const row = h('div', { class: 'notes guess-row' });
  inputs.forEach((input, i) => {
    if (i > 0) row.appendChild(h('span', { class: 'notes-arrow', 'aria-hidden': 'true', text: '<' }));
    row.appendChild(input);
  });

  const form = h(
    'form',
    {
      class: 'dialog',
      novalidate: true,
      onsubmit: (e: Event) => {
        e.preventDefault();
        handlers.submitGuess();
      },
    },
    h('h2', { id: 'guess-title', text: 'I know my five!' }),
    h('p', { class: 'warn', role: 'note' }, h('strong', { text: 'One chance only.' }), ' If any number is wrong, you are out.'),
    h('p', { class: 'muted', text: 'Enter your five numbers from left to right (ascending).' }),
    row,
    ui.guessError ? h('p', { class: 'form-error', role: 'alert', testid: 'guess-error', text: ui.guessError }) : null,
    h(
      'div',
      { class: 'dialog-actions' },
      h('button', { type: 'button', class: 'btn btn-ghost', testid: 'guess-cancel', onclick: () => handlers.closeGuess(), text: 'Cancel' }),
      h('button', { type: 'submit', class: 'btn btn-primary', testid: 'guess-submit', text: 'Submit guess' }),
    ),
  );

  const overlay = h(
    'div',
    {
      class: 'overlay',
      role: 'dialog',
      'aria-modal': 'true',
      'aria-labelledby': 'guess-title',
      testid: 'guess-dialog',
      onkeydown: (e: KeyboardEvent) => {
        if (e.key === 'Escape') handlers.closeGuess();
      },
      onclick: (e: MouseEvent) => {
        if (e.target === overlay) handlers.closeGuess();
      },
    },
    form,
  );
  return overlay;
}

export function renderToast(message: string, handlers: TableHandlers): HTMLElement {
  return h(
    'div',
    { class: 'toast', role: 'alert', testid: 'toast' },
    h('span', { text: message }),
    h('button', {
      type: 'button',
      class: 'toast-close',
      testid: 'toast-close',
      'aria-label': 'Dismiss message',
      onclick: () => handlers.dismissToast(),
      text: '×',
    }),
  );
}
