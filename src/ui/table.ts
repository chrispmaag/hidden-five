import { COLORS, NOTCH_COUNT, STAND_SIZE, type Clue, type CompareClue, type OpponentView, type PlayerView } from '../engine/types';
import { renderBoard, renderNotes } from './board';
import { renderGuessDialog, renderToast } from './dialogs';
import { clear, h } from './dom';
import {
  STATUS,
  canGuess,
  guessResultText,
  guessResults,
  hostName,
  newestPoolTile,
  instructionText,
  isMyTurn,
  logSentence,
  opponentsInTurnOrder,
  outcomeText,
  playerName,
  turnText,
  wrongSlotLines,
  type GuessResult,
} from './format';
import type { TableHandlers, UiState } from './state';
import { colorName, glyph, tileBack, tileFace, tileLabel } from './tile';

export type { TableHandlers, UiState } from './state';

/**
 * Full re-render of the table for one PlayerView. Pure DOM building: all
 * player-supplied text goes through textContent.
 */
export function renderTable(root: HTMLElement, view: PlayerView, ui: UiState, handlers: TableHandlers): void {
  clear(root);
  const myTurn = isMyTurn(view);
  const table = h('div', {
    class: `table${myTurn ? ` is-my-turn turn-${view.phase}` : ''}${myTurn && ui.animate.turnStart ? ' turn-start' : ''}`,
    testid: 'table',
    'data-phase': view.phase,
    'data-my-turn': myTurn ? 'true' : 'false',
  });

  const myName = playerName(view, view.me);
  const opps = opponentsInTurnOrder(view);

  const top = h(
    'div',
    { class: 'top' },
    renderStatus(view),
    view.phase === 'over' ? renderGameOver(view, ui, handlers) : null,
    ui.connection === 'disconnected' && view.phase !== 'over' ? renderDisconnected(view, ui, handlers) : null,
    view.myEliminated && view.phase !== 'over'
      ? h('div', { class: 'panel banner-info', role: 'status', testid: 'eliminated-banner', text: STATUS.eliminated })
      : null,
  );

  const oppsEl = h(
    'section',
    { class: `opps${opps.length > 1 ? ' opps-multi' : ''}`, 'data-count': opps.length, 'aria-label': 'Other players' },
    opps.map((o) => renderOpponent(view, o, ui)),
  );

  const main = h('section', { class: 'col-main', 'aria-label': 'Table' }, renderPool(view, ui, handlers), renderMine(view, ui, handlers));

  const side = h(
    'aside',
    { class: 'col-side', 'aria-label': 'Deduction' },
    h(
      'section',
      { class: 'panel deduce', 'aria-labelledby': 'deduce-title' },
      h(
        'div',
        { class: 'panel-head' },
        h('h2', { id: 'deduce-title', class: 'player-name', text: `${myName}'s five` }),
        canGuess(view)
          ? h('button', {
              type: 'button',
              class: `btn btn-primary btn-guess${view.phase === 'mustGuess' && myTurn ? ' pulse' : ''}`,
              testid: 'guess-open',
              onclick: () => handlers.openGuess(),
              text: 'I know my five!',
            })
          : null,
      ),
      renderNotes(view, ui, handlers),
      renderBoard(view, ui, handlers),
      h(
        'p',
        { class: 'legend muted' },
        h('span', { class: 'legend-item' }, h('span', { class: 'key key-open', 'aria-hidden': 'true' }), 'still possible'),
        h('span', { class: 'legend-item' }, h('span', { class: 'key key-last', 'aria-hidden': 'true' }), 'only option left'),
        h('span', { class: 'legend-item' }, h('span', { class: 'key key-auto', 'aria-hidden': 'true' }), 'seen on the table'),
        h('span', { class: 'legend-item' }, h('span', { class: 'key key-manual', 'aria-hidden': 'true' }), 'crossed by you'),
      ),
    ),
    renderLog(view),
  );

  table.append(top, oppsEl, main, side);
  root.appendChild(table);

  if (ui.guessOpen && canGuess(view)) root.appendChild(renderGuessDialog(view, ui, handlers));
  if (ui.toast) root.appendChild(renderToast(ui.toast, handlers));
}

function renderStatus(view: PlayerView): HTMLElement {
  const myTurn = isMyTurn(view);
  const meta = h('span', { class: 'status-meta muted', text: `Turn ${view.turn} \u00b7 Supply ${view.supplyCount}` });
  if (myTurn) {
    return h(
      'div',
      { class: `status status-mine${view.phase === 'mustGuess' ? ' status-must' : ''}`, testid: 'status', role: 'status', 'aria-live': 'polite' },
      h(
        'div',
        { class: 'status-main' },
        h('span', { class: 'status-turn your-turn', testid: 'your-turn-banner', text: 'Your turn' }),
        h('span', { class: 'status-text', text: instructionText(view) }),
      ),
      meta,
    );
  }
  return h(
    'div',
    { class: 'status', testid: 'status', role: 'status', 'aria-live': 'polite' },
    turnText(view) ? h('span', { class: 'status-turn', text: turnText(view) }) : null,
    h('span', { class: 'status-text', text: instructionText(view) }),
    meta,
  );
}

function renderGameOver(view: PlayerView, ui: UiState, handlers: TableHandlers): HTMLElement {
  const win = view.winner === view.me;
  const stands = view.finalStands;
  const order = [view.me, ...opponentsInTurnOrder(view).map((o) => o.id)];
  const standRow = (id: number) => {
    const isMe = id === view.me;
    const label = isMe ? `${playerName(view, id)} (you)` : playerName(view, id);
    return h(
      'div',
      { class: `final-stand${id === view.winner ? ' is-winner' : ''}` },
      h('h3', { text: id === view.winner ? `${label} ★` : label }),
      h('div', { class: 'tile-row', testid: `final-stand-${id}` }, (stands?.[id] ?? []).map((n) => tileFace(n, { size: 'sm' }))),
    );
  };
  return h(
    'section',
    { class: `panel game-over${win ? ' is-win' : ' is-loss'}`, testid: 'game-over', 'aria-labelledby': 'over-title' },
    h('h2', { id: 'over-title', class: 'over-title', text: outcomeText(view) }),
    renderGuessResults(view),
    stands ? h('div', { class: 'final-stands' }, order.map(standRow)) : null,
    h(
      'div',
      { class: 'actions' },
      ui.isHost
        ? h('button', { type: 'button', class: 'btn btn-primary', testid: 'play-again', onclick: () => handlers.playAgain(), text: 'Play again' })
        : h('p', { class: 'muted waiting-host', testid: 'waiting-host', text: `Waiting for ${hostName(view, ui.seats)} to start a new game…` }),
      h('button', { type: 'button', class: 'btn', testid: 'back-to-lobby', onclick: () => handlers.backToLobby(), text: 'Back to lobby' }),
    ),
  );
}

/** Every guess of the game: a congratulation, or the guess next to the real numbers. */
function renderGuessResults(view: PlayerView): HTMLElement | null {
  const results = guessResults(view);
  if (!results.length) return null;
  return h('div', { class: 'guess-results', testid: 'guess-results' }, results.map((r) => renderGuessResult(r, view)));
}

function renderGuessResult(r: GuessResult, view: PlayerView): HTMLElement {
  const id = r.player;
  const head = h('p', { class: 'guess-result-text', testid: `guess-result-text-${id}`, text: guessResultText(r, view) });
  const box = h(
    'div',
    { class: `guess-result ${r.correct ? 'is-correct' : 'is-wrong'}`, testid: `guess-result-${id}` },
    head,
  );
  box.setAttribute('data-correct', String(r.correct));
  if (r.correct || !r.actual.length) return box;

  const row = (label: string, nums: number[], kind: 'guessed' | 'actual') =>
    h(
      'div',
      { class: 'guess-compare-row' },
      h('span', { class: 'guess-compare-label', text: label }),
      h(
        'div',
        { class: 'tile-row', testid: `guess-${kind}-${id}` },
        nums.map((n, i) => {
          const wrong = r.wrongSlots.includes(i);
          const el = tileFace(n, {
            size: 'sm',
            className: wrong ? (kind === 'guessed' ? 'slot-wrong' : 'slot-fix') : 'slot-ok',
            testid: `guess-${kind}-${id}-${i}`,
          });
          el.setAttribute('data-match', String(!wrong));
          return el;
        }),
      ),
    );
  box.append(
    h(
      'div',
      { class: 'guess-compare' },
      row(id === view.me ? 'Your guess' : 'Guessed', r.guessed, 'guessed'),
      row('Actual', r.actual, 'actual'),
    ),
    h('ul', { class: 'guess-wrong-list', testid: `guess-wrong-list-${id}` }, wrongSlotLines(r).map((t) => h('li', { text: t }))),
  );
  return box;
}

function renderDisconnected(view: PlayerView, ui: UiState, handlers: TableHandlers): HTMLElement {
  const gone = ui.seats.filter((s) => !s.connected && s.id !== view.me && !s.isAI).map((s) => s.name);
  const text = ui.isHost
    ? gone.length
      ? `${gone.join(', ')} disconnected. Their turns cannot be played until they rejoin.`
      : 'A player disconnected.'
    : 'Lost the connection to the table. This game cannot continue.';
  return h(
    'section',
    { class: 'panel banner-error', role: 'alert', testid: 'disconnected' },
    h('h2', { text: 'Connection lost' }),
    h('p', { text }),
    h('button', { type: 'button', class: 'btn', testid: 'back-to-lobby', onclick: () => handlers.backToLobby(), text: 'Back to lobby' }),
  );
}

/**
 * A stand with its 6 sort notches: sort clue tiles sit under the notch they
 * fell into, compare clue tiles under the slot they were compared with.
 */
function renderStand(slots: HTMLElement[], clues: Clue[], testid: string, ariaLabel: string): HTMLElement {
  const stand = h('div', { class: 'stand', testid, role: 'group', 'aria-label': ariaLabel });
  for (let col = 0; col < NOTCH_COUNT + STAND_SIZE; col++) {
    if (col % 2 === 0) {
      const notch = col / 2;
      const sorts = clues.filter((c) => c.kind === 'sort' && c.notch === notch);
      stand.append(
        h('div', { class: 'notch', 'aria-hidden': 'true' }),
        h('div', { class: 'slot-label' }),
        h(
          'div',
          {
            class: 'clue-stack notch-stack',
            role: 'list',
            'aria-label': `Notch ${notch}: ${sorts.length} sorted tile${sorts.length === 1 ? '' : 's'}`,
          },
          sorts.map((c) => h('div', { role: 'listitem', class: 'clue' }, tileFace(c.tile, { size: 'sm', label: `${c.tile} sorted into notch ${notch}`, testid: `clue-${c.tile}` }))),
        ),
      );
    } else {
      const slot = (col - 1) / 2;
      const compares = clues.filter((c): c is CompareClue => c.kind === 'compare' && c.slot === slot);
      stand.append(
        h('div', { class: 'slot' }, slots[slot]),
        h('div', { class: 'slot-label', 'aria-hidden': 'true', text: slot + 1 }),
        h(
          'div',
          { class: 'clue-stack', role: 'list', 'aria-label': `Compared with slot ${slot + 1}` },
          compares.map((c) => renderCompareClue(c)),
        ),
      );
    }
  }
  return stand;
}

function renderCompareClue(c: CompareClue): HTMLElement {
  return h(
    'div',
    { role: 'listitem', class: `clue compare ${c.same ? 'is-same' : 'is-diff'}` },
    tileFace(c.tile, {
      size: 'sm',
      testid: `clue-${c.tile}`,
      label: `${c.tile} compared with slot ${c.slot + 1}: ${c.same ? 'same dots' : 'different dots'}`,
    }),
    h('span', { class: 'mark', 'aria-hidden': 'true', text: c.same ? '✓' : '✗' }),
  );
}

function renderOpponent(view: PlayerView, opp: OpponentView, ui: UiState): HTMLElement {
  const name = opp.name || playerName(view, opp.id);
  const current = view.phase !== 'over' && view.current === opp.id;
  const seat = ui.seats.find((s) => s.id === opp.id);
  const badges: (HTMLElement | null)[] = [
    current ? h('span', { class: 'badge badge-turn', text: 'Their turn' }) : null,
    opp.eliminated ? h('span', { class: 'badge badge-bad', testid: `opp-out-${opp.id}`, text: 'Out' }) : null,
    opp.guessed && !opp.eliminated ? h('span', { class: 'badge', text: 'Guessed' }) : null,
    seat && !seat.connected ? h('span', { class: 'badge badge-warn', testid: `opp-disconnected-${opp.id}`, text: 'Disconnected' }) : null,
  ];
  const tiles = opp.stand.map((n) => tileFace(n, { size: 'lg', testid: `opp-tile-${n}` }));
  return h(
    'section',
    {
      class: `panel opp-panel${current ? ' is-current' : ''}${opp.eliminated ? ' is-out' : ''}`,
      testid: `opp-panel-${opp.id}`,
      'aria-labelledby': `opp-name-${opp.id}`,
      'aria-current': current ? 'true' : undefined,
    },
    h('div', { class: 'panel-head' }, h('h2', { id: `opp-name-${opp.id}`, class: 'player-name', testid: `opp-name-${opp.id}`, text: name }), ...badges),
    renderStand(tiles, opp.clues, `opp-stand-${opp.id}`, `${name}'s stand`),
  );
}

function renderPool(view: PlayerView, ui: UiState, handlers: TableHandlers): HTMLElement {
  const myTurn = isMyTurn(view);
  const live = !(ui.connection === 'disconnected' && !ui.isHost);
  const canReveal = myTurn && live && view.phase === 'reveal';
  const canClue = myTurn && live && view.phase === 'clue';

  const reveal = h('div', { class: `reveal-row${canReveal ? ' is-active' : ''}`, role: 'group', 'aria-label': 'Reveal a tile from the supply' });
  for (const c of COLORS) {
    const count = view.supplyCountByColor[c] ?? 0;
    reveal.appendChild(
      h(
        'button',
        {
          type: 'button',
          class: `reveal-btn c${c}`,
          testid: `reveal-color-${c}`,
          disabled: !canReveal || count === 0,
          'aria-label': `Reveal a ${colorName(c)} tile (${count} left)`,
          onclick: () => handlers.act({ type: 'reveal', color: c }),
        },
        glyph(c),
        h('span', { class: 'reveal-count', text: count }),
      ),
    );
  }

  const newest = newestPoolTile(view);
  const pool = h('div', { class: `pool-tiles${canClue ? ' is-active' : ''}`, role: 'group', 'aria-label': 'Face-up pool' });
  if (view.pool.length === 0) pool.appendChild(h('p', { class: 'muted empty', text: 'No face-up tiles yet.' }));
  for (const n of view.pool) {
    const selected = ui.selected === n;
    const isNew = n === newest;
    const cls = [selected ? 'is-selected' : '', isNew ? 'is-new' : '', isNew && ui.animate.newTile ? 'pop-in' : ''].filter(Boolean).join(' ');
    const btn = tileFace(n, {
      size: 'md',
      button: true,
      testid: `pool-tile-${n}`,
      className: cls,
      label: isNew ? `${tileLabel(n)}, newest` : undefined,
    });
    if (isNew) {
      btn.setAttribute('data-new', 'true');
      btn.appendChild(h('span', { class: 'new-badge', 'aria-hidden': 'true', text: 'New' }));
    }
    btn.setAttribute('aria-pressed', selected ? 'true' : 'false');
    if (!canClue) btn.setAttribute('disabled', '');
    btn.addEventListener('click', () => handlers.selectPoolTile(n));
    pool.appendChild(btn);
  }

  const hint =
    ui.selected !== null && canClue
      ? `Tile ${ui.selected} selected: Sort it, or click one of your slots to compare dots.`
      : canClue
        ? 'Select a pool tile to ask about.'
        : '';
  const actions = h(
    'div',
    { class: 'pool-actions' },
    h('span', { class: 'hint muted', 'aria-live': 'polite', text: hint }),
    h('button', {
      type: 'button',
      class: 'btn btn-primary',
      testid: 'sort-btn',
      disabled: !(canClue && ui.selected !== null),
      onclick: () => {
        if (ui.selected !== null) handlers.act({ type: 'sort', tile: ui.selected });
      },
      text: 'Sort',
    }),
  );

  return h(
    'section',
    { class: `panel area-pool${myTurn ? ' is-my-turn' : ''}`, 'aria-labelledby': 'pool-title' },
    h('div', { class: 'panel-head' }, h('h2', { id: 'pool-title', text: 'Pool' }), h('span', { class: 'muted', text: `${view.supplyCount} face-down in supply` })),
    reveal,
    pool,
    actions,
  );
}

function renderMine(view: PlayerView, ui: UiState, handlers: TableHandlers): HTMLElement {
  const comparing = isMyTurn(view) && view.phase === 'clue' && ui.selected !== null && !(ui.connection === 'disconnected' && !ui.isHost);
  const slots = view.myStandColors.map((c, i) => {
    const btn = tileBack(c, {
      size: 'lg',
      button: true,
      testid: `my-slot-${i}`,
      className: comparing ? 'is-target' : '',
      label: comparing
        ? `Compare tile ${ui.selected} with your slot ${i + 1} (${colorName(c)})`
        : `Your slot ${i + 1}: ${colorName(c)}, hidden`,
    });
    if (!comparing) btn.setAttribute('disabled', '');
    btn.addEventListener('click', () => {
      if (ui.selected !== null) handlers.act({ type: 'compare', tile: ui.selected, slot: i });
    });
    return btn;
  });
  const badges: HTMLElement[] = [];
  if (isMyTurn(view)) badges.push(h('span', { class: 'badge badge-turn', text: 'Your turn' }));
  if (view.myEliminated) badges.push(h('span', { class: 'badge badge-bad', text: 'Out' }));
  else if (view.myGuessed) badges.push(h('span', { class: 'badge', text: 'Guessed' }));
  return h(
    'section',
    { class: `panel area-mine${isMyTurn(view) ? ' is-current is-my-turn' : ''}`, 'aria-labelledby': 'mine-title' },
    h(
      'div',
      { class: 'panel-head' },
      h('h2', { id: 'mine-title', class: 'player-name' }, h('span', { class: 'name-badge', testid: 'my-name', text: playerName(view, view.me) }), h('span', { class: 'muted you', text: ' (you)' })),
      ...badges,
    ),
    renderStand(slots, view.myClues, 'my-stand', 'Your stand'),
  );
}

function renderLog(view: PlayerView): HTMLElement {
  const list = h('ol', { class: 'log', testid: 'log', 'aria-label': 'Game log, newest first' });
  for (let i = view.log.length - 1; i >= 0; i--) {
    const e = view.log[i];
    list.appendChild(h('li', { class: `log-${e.type}${'player' in e && e.player === view.me ? ' log-me' : ''}`, text: logSentence(e, view) }));
  }
  if (view.log.length === 0) list.appendChild(h('li', { class: 'muted', text: 'No moves yet.' }));
  return h('section', { class: 'panel', 'aria-labelledby': 'log-title' }, h('h2', { id: 'log-title', text: 'Log' }), list);
}
