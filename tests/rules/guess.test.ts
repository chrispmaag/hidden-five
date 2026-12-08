import { describe, it, expect } from 'vitest';
import type { Action, GameState, PlayerId } from '../../src/engine/types';
import { STAND_A, STAND_B, act, buildState, expectError, newGame, other } from './helpers';

const guess = (s: GameState, player: PlayerId, numbers: number[]): Action => ({ type: 'guess', player, numbers });
const correct = (s: GameState, p: PlayerId): Action => guess(s, p, [...s.players[p].stand]);
/** A guess that differs from the real stand in exactly one slot but is still well-formed. */
function nearMiss(s: GameState, p: PlayerId): Action {
  const st = [...s.players[p].stand];
  const used = new Set([...s.players[0].stand, ...s.players[1].stand]);
  // Find a replacement for the last slot that keeps the guess ascending.
  for (let n = st[3] + 1; n <= 60; n++) {
    if (n !== st[4] && !used.has(n)) {
      st[4] = n;
      return guess(s, p, st);
    }
  }
  st[0] = st[0] === 1 ? 2 : 1; // fallback (never needed for the fixtures used)
  return guess(s, p, st);
}

/** Fixture states for each phase in which guessing is allowed. */
function phases(): Record<string, GameState> {
  const reveal = newGame(31, 0);
  const clue = act(reveal, { type: 'reveal', player: 0, color: 2 });
  const mustGuess = buildState({ pool: [], supply: [], phase: 'mustGuess', current: 0, turn: 51 });
  return { reveal, clue, mustGuess };
}

describe('Guess and end of game', () => {
  for (const [name, s] of Object.entries(phases())) {
    for (const p of [0, 1] as PlayerId[]) {
      const role = p === s.current ? 'current' : 'non-current';
      it(`R-20 the ${role} player may guess during the ${name} phase`, () => {
        const next = act(s, correct(s, p));
        expect(next.phase).toBe('over');
        expect(next.winner).toBe(p);
      });
    }
  }

  it('R-20 guessing on the opponent\'s turn is never NOT_YOUR_TURN / WRONG_PHASE (wrong guess too)', () => {
    const s = newGame(2, 0);
    const r = act(s, nearMiss(s, 1));
    expect(r.phase).toBe('over');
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
      const s = newGame(4, 0);
      expectError(s, guess(s, 1, numbers), 'BAD_GUESS_FORMAT');
      expectError(s, guess(s, 0, numbers), 'BAD_GUESS_FORMAT');
      // The guess is still available afterwards.
      const ok = act(s, correct(s, 1));
      expect(ok.winner).toBe(1);
    });
  }

  it('R-21 the right numbers in the wrong order are BAD_GUESS_FORMAT, not a wrong guess', () => {
    const s = newGame(4, 0);
    expectError(s, guess(s, 0, [...s.players[0].stand].reverse()), 'BAD_GUESS_FORMAT');
    expect(act(s, correct(s, 0)).winner).toBe(0);
  });

  it('R-22 a player who has already guessed gets ALREADY_GUESSED', () => {
    // Unreachable in normal 2-player play (every guess ends the game): hand-built safety check.
    const base = buildState({ pool: [1, 2, 4, 5, 7], phase: 'reveal' });
    const s: GameState = {
      ...base,
      players: base.players.map((p) => (p.id === 1 ? { ...p, guessed: true } : p)),
    };
    expectError(s, guess(s, 1, STAND_B), 'ALREADY_GUESSED');
    expectError(s, guess(s, 1, [1, 2, 3]), 'ALREADY_GUESSED');
    // The other player is unaffected.
    expect(act(s, guess(s, 0, STAND_A)).winner).toBe(0);
  });

  it('R-22 a second guess after a finished game is rejected (GAME_OVER comes first)', () => {
    const s = newGame(6, 0);
    const over = act(s, nearMiss(s, 0));
    expectError(over, correct(over, 0), 'GAME_OVER');
  });

  for (const p of [0, 1] as PlayerId[]) {
    it(`R-23 a correct guess by player ${p} wins immediately`, () => {
      const s = newGame(10 + p, 0);
      const a = correct(s, p);
      const next = act(s, a);
      expect(next.phase).toBe('over');
      expect(next.winner).toBe(p);
      expect(next.players[p].guessed).toBe(true);
      expect(next.players[p].eliminated).toBe(false);
      expect(next.players[other(p)].guessed).toBe(false);
      expect(next.players[other(p)].eliminated).toBe(false);
      const [g, end] = next.log.slice(-2);
      expect(g).toEqual({ type: 'guess', turn: s.turn, player: p, numbers: s.players[p].stand, correct: true });
      expect(end).toEqual({ type: 'end', turn: s.turn, winner: p });
    });

    it(`R-24 a wrong guess by player ${p} eliminates them and the opponent wins immediately`, () => {
      const s = newGame(20 + p, 0);
      const a = nearMiss(s, p);
      const next = act(s, a);
      expect(next.phase).toBe('over');
      expect(next.winner).toBe(other(p));
      expect(next.players[p].guessed).toBe(true);
      expect(next.players[p].eliminated).toBe(true);
      // The opponent wins without having guessed.
      expect(next.players[other(p)].guessed).toBe(false);
      expect(next.players[other(p)].eliminated).toBe(false);
      const [g, end] = next.log.slice(-2);
      expect(g).toEqual({ type: 'guess', turn: s.turn, player: p, numbers: (a as { numbers: number[] }).numbers, correct: false });
      expect(end).toEqual({ type: 'end', turn: s.turn, winner: other(p) });
    });
  }

  it('R-24 guessing the opponent\'s numbers is just a wrong guess', () => {
    const s = newGame(9, 0);
    const next = act(s, guess(s, 0, s.players[1].stand));
    expect(next.winner).toBe(1);
    expect(next.players[0].eliminated).toBe(true);
  });

  it('R-25 once the game is over every action from either player is GAME_OVER', () => {
    for (const ender of ['correct', 'wrong'] as const) {
      const s0 = act(newGame(12, 0), { type: 'reveal', player: 0, color: 0 });
      const over = act(s0, ender === 'correct' ? correct(s0, 1) : nearMiss(s0, 1));
      expect(over.phase).toBe('over');
      for (const p of [0, 1] as PlayerId[]) {
        expectError(over, { type: 'reveal', player: p, color: 1 }, 'GAME_OVER');
        expectError(over, { type: 'sort', player: p, tile: over.pool[0] }, 'GAME_OVER');
        expectError(over, { type: 'compare', player: p, tile: over.pool[0], slot: 0 }, 'GAME_OVER');
        expectError(over, correct(over, p), 'GAME_OVER');
      }
    }
  });
});
