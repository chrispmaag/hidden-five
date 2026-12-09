// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest';
import { visibleNumbers } from '../../src/ui/board';
import { STATUS } from '../../src/ui/format';
import { createUiState } from '../../src/ui/state';
import { renderTable } from '../../src/ui/table';
import { MY_SECRET, OPP_STAND, STANDS4, VISIBLE, makeHandlers, makeView, makeView4, q, seat } from './fixtures';

let root: HTMLElement;
beforeEach(() => {
  document.body.innerHTML = '';
  root = document.createElement('div');
  document.body.appendChild(root);
});

const revealDisabled = () => [0, 1, 2, 3, 4].map((c) => (q(root, `reveal-color-${c}`) as HTMLButtonElement).disabled);

describe('renderTable phases', () => {
  it('reveal phase on my turn', () => {
    renderTable(root, makeView({ phase: 'reveal' }), createUiState(), makeHandlers());
    const table = q(root, 'table')!;
    expect(table.getAttribute('data-phase')).toBe('reveal');
    expect(table.getAttribute('data-my-turn')).toBe('true');
    expect(q(root, 'status')!.textContent).toContain(STATUS.reveal);
    expect(q(root, 'status')!.textContent).toContain('Your turn');
    // yellow (4) supply is empty
    expect(revealDisabled()).toEqual([false, false, false, false, true]);
    expect((q(root, 'pool-tile-12') as HTMLButtonElement).disabled).toBe(true);
    expect((q(root, 'sort-btn') as HTMLButtonElement).disabled).toBe(true);
    expect(q(root, 'guess-open')).not.toBeNull();
  });

  it('reveal buttons show remaining counts', () => {
    renderTable(root, makeView(), createUiState(), makeHandlers());
    expect(q(root, 'reveal-color-0')!.textContent).toContain('8');
    expect(q(root, 'reveal-color-0')!.getAttribute('aria-label')).toBe('Reveal a green tile (8 left)');
  });

  it('clicking a reveal button emits a reveal intent', () => {
    const handlers = makeHandlers();
    renderTable(root, makeView(), createUiState(), handlers);
    q(root, 'reveal-color-2')!.click();
    expect(handlers.act).toHaveBeenCalledWith({ type: 'reveal', color: 2 });
  });

  it('clue phase: reveal disabled, pool selectable', () => {
    const handlers = makeHandlers();
    renderTable(root, makeView({ phase: 'clue' }), createUiState(), handlers);
    expect(q(root, 'status')!.textContent).toContain(STATUS.clue);
    expect(revealDisabled()).toEqual([true, true, true, true, true]);
    const tile = q(root, 'pool-tile-27') as HTMLButtonElement;
    expect(tile.disabled).toBe(false);
    tile.click();
    expect(handlers.selectPoolTile).toHaveBeenCalledWith(27);
    // no selection yet: sort and slots are inactive
    expect((q(root, 'sort-btn') as HTMLButtonElement).disabled).toBe(true);
    expect((q(root, 'my-slot-0') as HTMLButtonElement).disabled).toBe(true);
  });

  it('clue phase with a selected tile: Sort and slot compare emit intents', () => {
    const handlers = makeHandlers();
    const ui = createUiState();
    ui.selected = 27;
    renderTable(root, makeView({ phase: 'clue' }), ui, handlers);
    expect(q(root, 'pool-tile-27')!.getAttribute('aria-pressed')).toBe('true');
    q(root, 'sort-btn')!.click();
    expect(handlers.act).toHaveBeenLastCalledWith({ type: 'sort', tile: 27 });
    q(root, 'my-slot-3')!.click();
    expect(handlers.act).toHaveBeenLastCalledWith({ type: 'compare', tile: 27, slot: 3 });
  });

  it('mustGuess phase', () => {
    renderTable(root, makeView({ phase: 'mustGuess', pool: [], supplyCount: 0, supplyCountByColor: [0, 0, 0, 0, 0] }), createUiState(), makeHandlers());
    expect(q(root, 'table')!.getAttribute('data-phase')).toBe('mustGuess');
    expect(q(root, 'status')!.textContent).toContain(STATUS.mustGuess);
    expect(revealDisabled().every(Boolean)).toBe(true);
    expect(q(root, 'guess-open')!.className).toContain('pulse');
  });

  it("opponent's turn: everything disabled except the guess button", () => {
    renderTable(root, makeView({ current: 1, phase: 'clue' }), createUiState(), makeHandlers());
    expect(q(root, 'table')!.getAttribute('data-my-turn')).toBe('false');
    expect(q(root, 'status')!.textContent).toContain("Bob's turn\u2026");
    expect(revealDisabled().every(Boolean)).toBe(true);
    expect((q(root, 'pool-tile-12') as HTMLButtonElement).disabled).toBe(true);
    expect((q(root, 'sort-btn') as HTMLButtonElement).disabled).toBe(true);
    expect(q(root, 'guess-open')).not.toBeNull();
  });

  it('opponent reveal phase also disables reveal buttons', () => {
    renderTable(root, makeView({ current: 1, phase: 'reveal' }), createUiState(), makeHandlers());
    expect(revealDisabled().every(Boolean)).toBe(true);
  });

  it('over: shows winner, final stands and end buttons', () => {
    const handlers = makeHandlers();
    const ui = createUiState();
    ui.isHost = true;
    renderTable(
      root,
      makeView({ phase: 'over', winner: 0, myGuessed: true, finalStands: [MY_SECRET, OPP_STAND] }),
      ui,
      handlers,
    );
    const over = q(root, 'game-over')!;
    expect(over.textContent).toContain('You win!');
    expect(q(root, 'table')!.getAttribute('data-my-turn')).toBe('false');
    expect(q(root, 'final-stand-0')!.textContent).toContain('46');
    expect(q(root, 'final-stand-1')!.textContent).toContain('31');
    expect(over.textContent).toContain('Ada (you)');
    expect(over.textContent).toContain('Bob');
    expect(q(root, 'guess-open')).toBeNull();
    q(root, 'play-again')!.click();
    q(root, 'back-to-lobby')!.click();
    expect(handlers.playAgain).toHaveBeenCalledOnce();
    expect(handlers.backToLobby).toHaveBeenCalledOnce();
  });

  it('over: a wrong guess shows the guess next to the real numbers', () => {
    const log = [{ type: 'guess' as const, turn: 6, player: 0 as const, numbers: [7, 13, 24, 35, 51], correct: false }];
    renderTable(root, makeView({ phase: 'over', winner: 1, finalStands: [MY_SECRET, OPP_STAND], log }), createUiState(), makeHandlers());
    const box = q(root, 'guess-result-0')!;
    expect(box.getAttribute('data-correct')).toBe('false');
    expect(q(root, 'game-over')!.textContent).toContain('You lose \u2014 your guess was wrong');
    expect(q(root, 'guess-result-text-0')!.textContent).toBe('You guessed wrong and were eliminated: 2 of 5 numbers were wrong.');
    const nums = (kind: string) => [0, 1, 2, 3, 4].map((i) => q(root, `guess-${kind}-0-${i}`)!.getAttribute('data-n'));
    expect(nums('guessed')).toEqual(['7', '13', '24', '35', '51']);
    expect(nums('actual')).toEqual(['7', '18', '24', '35', '46']);
    const match = [0, 1, 2, 3, 4].map((i) => q(root, `guess-guessed-0-${i}`)!.getAttribute('data-match'));
    expect(match).toEqual(['true', 'false', 'true', 'true', 'false']);
    expect(q(root, 'guess-guessed-0-1')!.classList.contains('slot-wrong')).toBe(true);
    expect(q(root, 'guess-actual-0-1')!.classList.contains('slot-fix')).toBe(true);
    expect(q(root, 'guess-wrong-list-0')!.textContent).toContain('Slot 2: guessed 13, actually 18');
    expect(box.textContent).toContain('Your guess');
  });

  it('over: a correct guess is congratulated without a comparison', () => {
    const log = [{ type: 'guess' as const, turn: 6, player: 0 as const, numbers: [...MY_SECRET], correct: true }];
    renderTable(root, makeView({ phase: 'over', winner: 0, finalStands: [MY_SECRET, OPP_STAND], log }), createUiState(), makeHandlers());
    expect(q(root, 'guess-result-0')!.getAttribute('data-correct')).toBe('true');
    expect(q(root, 'guess-result-text-0')!.textContent).toBe('Congratulations \u2014 you guessed all five numbers correctly!');
    expect(q(root, 'guess-guessed-0')).toBeNull();
    expect(q(root, 'guess-wrong-list-0')).toBeNull();
  });

  it('over: loss and no-winner both say "You lose"', () => {
    const bobRight = { type: 'guess' as const, turn: 5, player: 1 as const, numbers: [...OPP_STAND], correct: true };
    renderTable(
      root,
      makeView({ phase: 'over', winner: 1, finalStands: [MY_SECRET, OPP_STAND], log: [bobRight] }),
      createUiState(),
      makeHandlers(),
    );
    expect(q(root, 'game-over')!.textContent).toContain('You lose \u2014 Bob found their five');
    expect(q(root, 'guess-result-text-1')!.textContent).toBe('Bob guessed all five numbers correctly.');
    renderTable(root, makeView({ phase: 'over', winner: null, finalStands: [MY_SECRET, OPP_STAND] }), createUiState(), makeHandlers());
    expect(q(root, 'game-over')!.textContent).toContain('You lose');
  });

  it('disconnected status shows a clear message', () => {
    const ui = createUiState();
    ui.connection = 'disconnected';
    renderTable(root, makeView(), ui, makeHandlers());
    expect(q(root, 'disconnected')!.textContent).toContain('Connection lost');
    expect(revealDisabled().every(Boolean)).toBe(true);
    expect(q(root, 'back-to-lobby')).not.toBeNull();
  });
});

describe('hidden information', () => {
  it('my own stand shows only "?"', () => {
    renderTable(root, makeView(), createUiState(), makeHandlers());
    for (let i = 0; i < 5; i++) {
      const slot = q(root, `my-slot-${i}`)!;
      expect(slot.textContent).toContain('?');
      expect(slot.textContent).not.toMatch(/\d/);
      expect(slot.hasAttribute('data-n')).toBe(false);
    }
  });

  it('my own numbers never appear outside the reference board', () => {
    renderTable(root, makeView({ phase: 'clue' }), createUiState(), makeHandlers());
    const clone = root.cloneNode(true) as HTMLElement;
    clone.querySelectorAll('.board').forEach((b) => b.remove());
    // Every tile number shown anywhere, plus every aria-label.
    const tileNums = [...clone.querySelectorAll('.tile-num')].map((el) => el.textContent);
    const labels = [...clone.querySelectorAll('[aria-label]')].map((el) => el.getAttribute('aria-label')!);
    const logText = q(clone, 'log')!.textContent!;
    for (const n of MY_SECRET) {
      expect(tileNums).not.toContain(String(n));
      expect(labels.filter((l) => new RegExp(`(^|\\D)${n}(\\D|$)`).test(l) && !/left\)$/.test(l))).toEqual([]);
      expect(logText).not.toMatch(new RegExp(`\\b${n}\\b`));
      expect(root.querySelector(`[data-n="${n}"]`)).toBeNull();
    }
  });

  it("the opponent's numbers do appear", () => {
    renderTable(root, makeView(), createUiState(), makeHandlers());
    const stand = q(root, 'opp-stand-1')!;
    for (const n of OPP_STAND) {
      const tile = q(stand, `opp-tile-${n}`)!;
      expect(tile).not.toBeNull();
      expect(tile.textContent).toContain(String(n));
    }
  });
});

describe('clue layout', () => {
  it('places sort clues under notches and compare clues under slots with markers', () => {
    renderTable(root, makeView(), createUiState(), makeHandlers());
    const opp = q(root, 'opp-stand-1')!;
    const notch3 = opp.querySelector('[aria-label^="Notch 3"]')!;
    expect(notch3.textContent).toContain('20');
    const diff = q(opp, 'clue-44')!.closest('.clue')!;
    expect(diff.classList.contains('is-diff')).toBe(true);
    expect(diff.textContent).toContain('✗');

    const mine = q(root, 'my-stand')!;
    expect(mine.querySelector('[aria-label^="Notch 4"]')!.textContent).toContain('41');
    const same = q(mine, 'clue-57')!.closest('.clue')!;
    expect(same.classList.contains('is-same')).toBe(true);
    expect(same.textContent).toContain('✓');
    expect(same.parentElement!.getAttribute('aria-label')).toBe('Compared with slot 2');
  });
});

describe('deduction board', () => {
  it('auto-crosses exactly the visible numbers', () => {
    const view = makeView();
    renderTable(root, view, createUiState(), makeHandlers());
    const auto = [...root.querySelectorAll('.crossed-auto')].map((el) => Number(el.getAttribute('data-testid')!.slice('board-cell-'.length)));
    expect(auto.sort((a, b) => a - b)).toEqual([...VISIBLE].sort((a, b) => a - b));
    expect([...visibleNumbers(view)].sort((a, b) => a - b)).toEqual([...VISIBLE].sort((a, b) => a - b));
    expect(root.querySelectorAll('[data-testid^="board-cell-"]').length).toBe(60);
  });

  it('manual crosses render and clicks toggle', () => {
    const handlers = makeHandlers();
    const ui = createUiState();
    ui.manual.add(7);
    renderTable(root, makeView(), ui, handlers);
    expect(q(root, 'board-cell-7')!.classList.contains('crossed-manual')).toBe(true);
    expect(q(root, 'board-cell-8')!.classList.contains('crossed-manual')).toBe(false);
    q(root, 'board-cell-8')!.click();
    expect(handlers.toggleCross).toHaveBeenCalledWith(8);
    // auto-crossed cells are not toggled
    q(root, 'board-cell-3')!.click();
    expect(handlers.toggleCross).toHaveBeenCalledTimes(1);
  });

  it('renders 5 note inputs with stored values', () => {
    const ui = createUiState();
    ui.notes = ['7', '', '', '', '46'];
    renderTable(root, makeView(), ui, makeHandlers());
    expect((q(root, 'note-0') as HTMLInputElement).value).toBe('7');
    expect((q(root, 'note-4') as HTMLInputElement).value).toBe('46');
  });
});

describe('log and text safety', () => {
  it('writes readable sentences, newest first', () => {
    renderTable(root, makeView(), createUiState(), makeHandlers());
    const items = [...q(root, 'log')!.querySelectorAll('li')].map((li) => li.textContent);
    expect(items[0]).toBe('You compared 33 with slot 1: different dots');
    expect(items).toContain('You revealed 12');
    expect(items).toContain('Bob sorted 20 into notch 3');
    expect(items).toContain('Bob revealed 27');
  });

  it('renders player names as text, not HTML', () => {
    const evil = '<img src=x onerror="window.__pwned=1"><b>Bob</b>';
    const view = makeView({ myName: '<script>x()</script>' });
    view.opponents[0].name = evil;
    renderTable(root, view, createUiState(), makeHandlers());
    expect(root.querySelector('img')).toBeNull();
    expect(root.querySelector('b')).toBeNull();
    expect(root.querySelector('script')).toBeNull();
    expect(root.textContent).toContain(evil);
    expect(root.textContent).toContain('<script>x()</script>');
  });
});

describe('guess dialog rendering', () => {
  it('is rendered when open and hidden once I have guessed', () => {
    const ui = createUiState();
    ui.guessOpen = true;
    renderTable(root, makeView(), ui, makeHandlers());
    expect(q(root, 'guess-dialog')!.textContent).toContain('One chance only');
    renderTable(root, makeView({ myGuessed: true, myEliminated: true }), ui, makeHandlers());
    expect(q(root, 'guess-dialog')).toBeNull();
    expect(q(root, 'guess-open')).toBeNull();
  });
});

describe('names', () => {
  it('shows my name on my stand and on the board card', () => {
    renderTable(root, makeView(), createUiState(), makeHandlers());
    expect(q(root, 'my-name')!.textContent).toBe('Ada');
    expect(root.querySelector('#deduce-title')!.textContent).toBe("Ada's five");
    expect(q(root, 'opp-name-1')!.textContent).toBe('Bob');
  });
});

describe('4-player table', () => {
  it('renders 3 opponent panels with names, in turn order after me', () => {
    renderTable(root, makeView4(), createUiState(), makeHandlers());
    const panels = [...root.querySelectorAll('[data-testid^="opp-panel-"]')].map((p) => p.getAttribute('data-testid'));
    expect(panels).toEqual(['opp-panel-2', 'opp-panel-3', 'opp-panel-0']);
    expect(q(root, 'opp-name-2')!.textContent).toBe('Dee');
    expect(q(root, 'opp-name-3')!.textContent).toBe('Eli');
    expect(q(root, 'opp-name-0')!.textContent).toBe('Ana');
    expect(q(root, 'my-name')!.textContent).toBe('Cy');
    for (const id of [0, 2, 3]) {
      const stand = q(root, `opp-stand-${id}`)!;
      for (const n of STANDS4[id]) expect(q(stand, `opp-tile-${n}`), `${id}:${n}`).not.toBeNull();
    }
    for (const n of MY_SECRET) expect(root.querySelector(`[data-n="${n}"]`)).toBeNull();
  });

  it('highlights the current player, marks Out and disconnected', () => {
    const ui = createUiState();
    ui.seats = [seat(0, 'Ana'), seat(1, 'Cy'), seat(2, 'Dee'), seat(3, 'Eli', { connected: false })];
    renderTable(root, makeView4(), ui, makeHandlers());
    expect(q(root, 'opp-panel-2')!.classList.contains('is-current')).toBe(true);
    expect(q(root, 'opp-panel-0')!.classList.contains('is-current')).toBe(false);
    expect(q(root, 'opp-out-3')!.textContent).toBe('Out');
    expect(q(root, 'opp-out-2')).toBeNull();
    expect(q(root, 'opp-disconnected-3')).not.toBeNull();
    expect(q(root, 'status')!.textContent).toContain("Dee's turn\u2026");
  });

  it('uses names in the log', () => {
    renderTable(root, makeView4(), createUiState(), makeHandlers());
    const items = [...q(root, 'log')!.querySelectorAll('li')].map((li) => li.textContent);
    expect(items).toEqual([
      'Dee revealed 27',
      'Eli guessed 5, 11, 32, 38, 58: wrong \u2014 Eli is out',
      'You sorted 41 into notch 4',
      'You revealed 41',
      'Ana compared 12 with slot 1: same dots',
      'Ana revealed 12',
    ]);
  });

  it('auto-crosses everything visible from all opponents', () => {
    const view = makeView4();
    renderTable(root, view, createUiState(), makeHandlers());
    const expected = [...STANDS4[0], ...STANDS4[2], ...STANDS4[3], 27, 50, 41, 12].sort((a, b) => a - b);
    const auto = [...root.querySelectorAll('.crossed-auto')].map((el) => Number(el.getAttribute('data-testid')!.slice(11))).sort((a, b) => a - b);
    expect(auto).toEqual(expected);
  });

  it('eliminated: shows the banner and hides the guess button', () => {
    renderTable(root, makeView4({ myGuessed: true, myEliminated: true }), createUiState(), makeHandlers());
    expect(q(root, 'eliminated-banner')!.textContent).toBe("You're out \u2014 watching the rest of the game");
    expect(q(root, 'guess-open')).toBeNull();
    renderTable(root, makeView4(), createUiState(), makeHandlers());
    expect(q(root, 'eliminated-banner')).toBeNull();
    expect(q(root, 'guess-open')).not.toBeNull();
  });

  it('end screen: winner by name and every final stand labelled', () => {
    const finalStands = [STANDS4[0], STANDS4[1], STANDS4[2], STANDS4[3]];
    const deeRight = { type: 'guess' as const, turn: 9, player: 2 as const, numbers: [...STANDS4[2]], correct: true };
    renderTable(root, makeView4({ phase: 'over', winner: 2, finalStands, log: [deeRight] }), createUiState(), makeHandlers());
    const over = q(root, 'game-over')!;
    expect(over.querySelector('h2')!.textContent).toBe('You lose \u2014 Dee found their five');
    for (const id of [0, 1, 2, 3]) expect(q(root, `final-stand-${id}`)!.textContent).toContain(String(STANDS4[id][0]));
    const labels = [...over.querySelectorAll('h3')].map((h) => h.textContent);
    expect(labels).toEqual(['Cy (you)', 'Dee \u2605', 'Eli', 'Ana']);
    // guest (not host): no Play again
    expect(q(root, 'play-again')).toBeNull();
    expect(q(root, 'waiting-host')!.textContent).toContain('Waiting for Ana to start a new game');

    const ui = createUiState();
    ui.isHost = true;
    renderTable(root, makeView4({ phase: 'over', winner: 1, finalStands }), ui, makeHandlers());
    expect(q(root, 'game-over')!.textContent).toContain('You win!');
    expect(q(root, 'play-again')).not.toBeNull();
    expect(q(root, 'waiting-host')).toBeNull();
  });
});
