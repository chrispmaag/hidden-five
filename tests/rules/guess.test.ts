import { describe, it, expect } from 'vitest';
import type { Action, GameState, PlayerId } from '../../src/engine/types';
import {
  PLAYER_COUNTS,
  act,
  buildState,
  expectError,
  newGame,
  other,
  seats,
  wrongGuess,
} from './helpers';

const guess = (player: PlayerId, numbers: number[]): Action => ({ type: 'guess', player, numbers });
const correct = (s: GameState, p: PlayerId): Action => guess(p, [...s.players[p].stand]);
const wrong = (s: GameState, p: PlayerId): Action => guess(p, wrongGuess(s, p));

/** States for each phase in which guessing is allowed. */
function phases(n: number): Record<string, GameState> {
  const reveal = newGame(31, 0, n);
  const clue = act(reveal, { type: 'reveal', player: 0, color: 2 });
  const mustGuess = buildState({ players: n, pool: [], supply: [], phase: 'mustGuess', current: 0, turn: 60 });
  return { reveal, clue, mustGuess };
}

describe('Guess: any time, format, once', () => {
  for (const n of PLAYER_COUNTS) {
    for (const [name, s] of Object.entries(phases(n))) {
      it(`R-20 [N=${n}] every player, current or not, may guess during the ${name} phase`, () => {
        for (const p of seats(n)) {
          const next = act(s, correct(s, p));
          expect(next.phase).toBe('over');
          expect(next.winner).toBe(p);
        }
      });
    }
  }

  it('R-20 a wrong guess on someone else\'s turn is accepted (never NOT_YOUR_TURN / WRONG_PHASE)', () => {
    for (const n of PLAYER_COUNTS) {
      const s = newGame(2, 0, n);
      expect(applyOk(s, wrong(s, 1))).toBe(true);
    }
  });

  const malformed: [string, number[]][] = [
    ['four numbers', [1, 2, 3, 4]],
    ['six numbers', [1, 2, 3, 4, 5, 6]],
    ['empty', []],
    ['descending', [50, 40, 30, 20, 10]],
    ['not strictly ascending (duplicate)', [1, 2, 2, 3, 4]],
    ['zero', [0, 1, 2, 3, 4]],
    ['above 60', [56, 57, 58, 59, 61]],
    ['non-integer', [1, 2, 3.5, 4, 5]],
    ['NaN', [1, 2, Number.NaN, 4, 5]],
  ];
  for (const [label, numbers] of malformed) {
    it(`R-21 malformed guess (${label}) is BAD_GUESS_FORMAT and not consumed`, () => {
      const s = newGame(4, 0, 3);
      for (const p of seats(3)) expectError(s, guess(p, numbers), 'BAD_GUESS_FORMAT');
      expect(act(s, correct(s, 1)).winner).toBe(1);
    });
  }

  it('R-21 the right numbers in the wrong order are BAD_GUESS_FORMAT, not a wrong guess', () => {
    const s = newGame(4, 0);
    expectError(s, guess(0, [...s.players[0].stand].reverse()), 'BAD_GUESS_FORMAT');
    expect(act(s, correct(s, 0)).winner).toBe(0);
  });

  for (const n of [3, 4]) {
    it(`R-22 [N=${n}] an eliminated player cannot guess again (ALREADY_GUESSED), even correctly`, () => {
      const s0 = newGame(15, 0, n);
      const s = act(s0, wrong(s0, 1));
      expect(s.phase).not.toBe('over');
      expectError(s, correct(s, 1), 'ALREADY_GUESSED');
      expectError(s, wrong(s, 1), 'ALREADY_GUESSED');
      expectError(s, guess(1, [3, 2, 1]), 'ALREADY_GUESSED'); // precedence over BAD_GUESS_FORMAT (R-34)
    });
  }

  it('R-22 [N=2] a second guess after a finished game is GAME_OVER (comes first)', () => {
    const s = newGame(6, 0);
    const over = act(s, wrong(s, 0));
    expectError(over, correct(over, 0), 'GAME_OVER');
  });
});

describe('Guess: outcomes', () => {
  for (const n of PLAYER_COUNTS) {
    it(`R-23 [N=${n}] a correct guess by any seat wins immediately`, () => {
      for (const p of seats(n)) {
        const s = newGame(10 + p, 0, n);
        const next = act(s, correct(s, p));
        expect(next.phase).toBe('over');
        expect(next.winner).toBe(p);
        expect(next.players[p].guessed).toBe(true);
        expect(next.players[p].eliminated).toBe(false);
        for (const q of seats(n).filter((x) => x !== p)) {
          expect(next.players[q].guessed).toBe(false);
          expect(next.players[q].eliminated).toBe(false);
        }
        const [g, end] = next.log.slice(-2);
        expect(g).toEqual({ type: 'guess', turn: s.turn, player: p, numbers: s.players[p].stand, correct: true });
        expect(end).toEqual({ type: 'end', turn: s.turn, winner: p });
      }
    });
  }

  it('R-23 [N=4] a correct guess wins even with three other players still in', () => {
    const s0 = newGame(50, 0, 4);
    const s1 = act(s0, wrong(s0, 3)); // seat 3 out, three remain
    const over = act(s1, correct(s1, 2));
    expect(over.winner).toBe(2);
    expect(over.phase).toBe('over');
  });

  for (const p of [0, 1] as PlayerId[]) {
    it(`R-24 [N=2] a wrong guess by player ${p} eliminates them and the opponent wins immediately`, () => {
      const s = newGame(20 + p, 0);
      const a = wrong(s, p);
      const next = act(s, a);
      expect(next.phase).toBe('over');
      expect(next.winner).toBe(other(p));
      expect(next.players[p].guessed).toBe(true);
      expect(next.players[p].eliminated).toBe(true);
      expect(next.players[other(p)].guessed).toBe(false);
      expect(next.players[other(p)].eliminated).toBe(false);
      const [g, end] = next.log.slice(-2);
      expect(g).toEqual({ type: 'guess', turn: s.turn, player: p, numbers: (a as { numbers: number[] }).numbers, correct: false });
      expect(end).toEqual({ type: 'end', turn: s.turn, winner: other(p) });
    });
  }

  it('R-24 guessing another player\'s numbers is just a wrong guess', () => {
    const s = newGame(9, 0);
    const next = act(s, guess(0, s.players[1].stand));
    expect(next.winner).toBe(1);
    expect(next.players[0].eliminated).toBe(true);
  });

  for (const n of [3, 4]) {
    it(`R-39 [N=${n}] after one wrong guess by a non-current player the game continues unchanged otherwise`, () => {
      const s0 = act(newGame(60, 0, n), { type: 'reveal', player: 0, color: 1 });
      const a = wrong(s0, 1);
      const s = act(s0, a);
      expect(s.phase).toBe('clue');
      expect(s.current).toBe(0);
      expect(s.turn).toBe(s0.turn);
      expect(s.winner).toBeNull();
      expect(s.pool).toEqual(s0.pool);
      expect(s.players[1].eliminated).toBe(true);
      expect(s.players[1].guessed).toBe(true);
      expect(s.log.at(-1)).toEqual({ type: 'guess', turn: s0.turn, player: 1, numbers: (a as { numbers: number[] }).numbers, correct: false });
      expect(s.log.some((e) => e.type === 'end')).toBe(false);
      // Play continues normally.
      const after = act(s, { type: 'sort', player: 0, tile: s.pool[0] });
      expect(after.current).toBe(2);
    });
  }

  it('R-39 [N=3] the last remaining player wins without ever guessing', () => {
    const s0 = newGame(61, 0, 3);
    const s1 = act(s0, wrong(s0, 1));
    const s2 = act(s1, wrong(s1, 2));
    expect(s2.phase).toBe('over');
    expect(s2.winner).toBe(0);
    expect(s2.players[0].guessed).toBe(false);
    expect(s2.players[0].eliminated).toBe(false);
    expect(s2.log.at(-1)).toEqual({ type: 'end', turn: s1.turn, winner: 0 });
    expect(s2.log.at(-2)).toMatchObject({ type: 'guess', player: 2, correct: false });
  });

  it('R-39 [N=4] three wrong guesses leave the fourth player as winner; earlier ones keep it going', () => {
    let s = newGame(62, 1, 4);
    for (const p of [0, 3]) {
      s = act(s, wrong(s, p as PlayerId));
      expect(s.phase).not.toBe('over');
      expect(s.winner).toBeNull();
    }
    s = act(s, wrong(s, 1)); // current player, last but one
    expect(s.phase).toBe('over');
    expect(s.winner).toBe(2);
  });

  for (const n of PLAYER_COUNTS) {
    it(`R-25 [N=${n}] once the game is over every action from every seat is GAME_OVER`, () => {
      for (const ender of ['correct', 'wrong'] as const) {
        let s = act(newGame(12, 0, n), { type: 'reveal', player: 0, color: 0 });
        if (ender === 'correct') s = act(s, correct(s, 1));
        else for (const p of seats(n).slice(1)) s = act(s, wrong(s, p));
        expect(s.phase).toBe('over');
        for (const p of seats(n)) {
          expectError(s, { type: 'reveal', player: p, color: 1 }, 'GAME_OVER');
          expectError(s, { type: 'sort', player: p, tile: s.pool[0] }, 'GAME_OVER');
          expectError(s, { type: 'compare', player: p, tile: s.pool[0], slot: 0 }, 'GAME_OVER');
          expectError(s, correct(s, p), 'GAME_OVER');
        }
      }
    });
  }
});

describe('Elimination during your own turn', () => {
  for (const n of [3, 4]) {
    it(`R-40 [N=${n}] current player guessing wrong in the clue step: turn passes at once, revealed tile stays`, () => {
      const s0 = act(newGame(70, 0, n), { type: 'reveal', player: 0, color: 3 });
      expect(s0.pool).toHaveLength(6);
      const s = act(s0, wrong(s0, 0));
      expect(s.players[0].eliminated).toBe(true);
      expect(s.current).toBe(1);
      expect(s.turn).toBe(s0.turn + 1);
      expect(s.phase).toBe('reveal');
      expect(s.pool).toEqual(s0.pool); // 6 tiles, including the one seat 0 revealed
      // The next player's reveal takes the pool past 6.
      const s2 = act(s, { type: 'reveal', player: 1, color: 0 });
      expect(s2.pool).toHaveLength(7);
      expect(s2.phase).toBe('clue');
    });

    it(`R-40 [N=${n}] current player guessing wrong in the reveal step: next seat starts a fresh turn`, () => {
      const s0 = newGame(71, n - 1 as PlayerId, n); // last seat starts, so the pass wraps to seat 0
      const s = act(s0, wrong(s0, (n - 1) as PlayerId));
      expect(s.current).toBe(0);
      expect(s.turn).toBe(2);
      expect(s.phase).toBe('reveal');
      expect(s.pool).toHaveLength(5);
    });
  }

  it('R-40 [N=4] the pass after an elimination skips seats that are already out', () => {
    const s = buildState({ players: 4, pool: [2, 4, 6, 7, 9], current: 1, phase: 'reveal', eliminated: [2], turn: 8 });
    const next = act(s, wrong(s, 1));
    expect(next.current).toBe(3);
    expect(next.turn).toBe(9);
    expect(next.phase).toBe('reveal');
  });

  it('R-40 [N=3] with an empty supply the new turn starts in clue phase and logs skipReveal (R-30)', () => {
    const s = buildState({ players: 3, pool: [2, 4, 6], supply: [], phase: 'clue', current: 0, turn: 44 });
    const next = act(s, wrong(s, 0));
    expect(next.current).toBe(1);
    expect(next.turn).toBe(45);
    expect(next.phase).toBe('clue');
    expect(next.pool).toEqual([2, 4, 6]);
    expect(next.log.at(-1)).toEqual({ type: 'skipReveal', turn: 45, player: 1 });
  });

  it('R-40 [N=3] a wrong guess by someone else leaves the current turn and phase untouched', () => {
    const s0 = act(newGame(72, 2, 3), { type: 'reveal', player: 2, color: 4 });
    const s = act(s0, wrong(s0, 0));
    expect(s.current).toBe(2);
    expect(s.phase).toBe('clue');
    expect(s.turn).toBe(s0.turn);
    expect(s.pool).toEqual(s0.pool);
  });
});

describe('Eliminated players watch from the sidelines', () => {
  it('R-41 [N=3] an eliminated player keeps their stand and clue tiles on the table', () => {
    let s = act(newGame(80, 1, 3), { type: 'reveal', player: 1, color: 0 });
    s = act(s, { type: 'sort', player: 1, tile: s.pool[0] });
    const clues = s.players[1].clues;
    const stand = s.players[1].stand;
    s = act(s, wrong(s, 1));
    expect(s.players[1].stand).toEqual(stand);
    expect(s.players[1].clues).toEqual(clues);
    // ...and never takes a turn action again.
    expect(s.current).toBe(2);
    expectError(s, { type: 'reveal', player: 1, color: 0 }, 'NOT_YOUR_TURN');
    expectError(s, { type: 'sort', player: 1, tile: s.pool[0] }, 'NOT_YOUR_TURN');
  });
});

function applyOk(s: GameState, a: Action): boolean {
  try {
    act(s, a);
    return true;
  } catch {
    return false;
  }
}
