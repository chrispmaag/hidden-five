import { describe, it, expect } from 'vitest';
import type { Color, GameState, PlayerId } from '../../src/engine/types';
import {
  PLAYER_COUNTS,
  act,
  buildState,
  colorOf,
  expectError,
  mulberry32,
  newGame,
  nextSeat,
  playRandom,
  seats,
  supplyCounts,
  wrongGuess,
} from './helpers';

const COLORS: Color[] = [0, 1, 2, 3, 4];

/** Fresh game advanced to the clue phase of turn 1 (seat 0 to move). */
function inCluePhase(seed = 7, n = 2): GameState {
  return act(newGame(seed, 0, n), { type: 'reveal', player: 0, color: 0 });
}

/** One full turn for the current player: reveal (if needed) + sort the last pool tile. */
function playTurn(s: GameState): GameState {
  if (s.phase === 'reveal') {
    const counts = supplyCounts(s);
    s = act(s, { type: 'reveal', player: s.current, color: COLORS.find((c) => counts[c] > 0)! });
  }
  return act(s, { type: 'sort', player: s.current, tile: s.pool[s.pool.length - 1] });
}

describe('Turn and Reveal', () => {
  for (const n of PLAYER_COUNTS) {
    it(`R-10 [N=${n}] only the current player may reveal`, () => {
      for (const start of seats(n)) {
        const s = newGame(5, start, n);
        for (const p of seats(n).filter((x) => x !== start)) {
          expectError(s, { type: 'reveal', player: p, color: 0 }, 'NOT_YOUR_TURN');
        }
      }
    });

    it(`R-10 [N=${n}] only the current player may ask a SORT or COMPARE clue`, () => {
      const s = inCluePhase(7, n);
      const tile = s.pool[0];
      for (const p of seats(n).slice(1)) {
        expectError(s, { type: 'sort', player: p, tile }, 'NOT_YOUR_TURN');
        expectError(s, { type: 'compare', player: p, tile, slot: 0 }, 'NOT_YOUR_TURN');
      }
    });
  }

  it('R-11 clues are rejected in the reveal phase with WRONG_PHASE', () => {
    const s = newGame(5, 0);
    expectError(s, { type: 'sort', player: 0, tile: s.pool[0] }, 'WRONG_PHASE');
    expectError(s, { type: 'compare', player: 0, tile: s.pool[0], slot: 2 }, 'WRONG_PHASE');
  });

  it('R-11 a second reveal in the clue phase is rejected with WRONG_PHASE', () => {
    const s = inCluePhase();
    for (const color of COLORS) expectError(s, { type: 'reveal', player: 0, color }, 'WRONG_PHASE');
  });

  for (const n of PLAYER_COUNTS) {
    it(`R-12 [N=${n}] reveal moves a supply tile of the chosen color into the pool and logs it`, () => {
      for (let seed = 1; seed <= 10; seed++) {
        for (const color of COLORS) {
          const s = newGame(seed, 1, n);
          const next = act(s, { type: 'reveal', player: 1, color });
          const added = next.pool.filter((t) => !s.pool.includes(t));
          expect(added).toHaveLength(1);
          const tile = added[0];
          expect(colorOf(tile)).toBe(color);
          expect(s.supply).toContain(tile);
          expect(next.supply).not.toContain(tile);
          expect(next.supply).toHaveLength(s.supply.length - 1);
          expect(next.pool).toHaveLength(6);
          for (const t of s.pool) expect(next.pool).toContain(t);
          expect(next.log.at(-1)).toEqual({ type: 'reveal', turn: 1, player: 1, tile });
          expect(next.phase).toBe('clue');
          expect(next.current).toBe(1);
          expect(next.turn).toBe(1);
          expect(next.players.map((p) => p.stand)).toEqual(s.players.map((p) => p.stand));
          expect(next.players.map((p) => p.clues)).toEqual(s.players.map((p) => p.clues));
        }
      }
    });

    it(`R-12 [N=${n}] while the supply lasts the pool has 5 tiles at turn start and 6 during the clue step`, () => {
      playRandom(newGame(11, 0, n), mulberry32(11), Infinity, (_prev, _a, next) => {
        if (next.supply.length === 0) return;
        if (next.phase === 'reveal') expect(next.pool).toHaveLength(5);
        if (next.phase === 'clue') expect(next.pool).toHaveLength(6);
      });
    });

    it(`R-13 [N=${n}] revealing a color with no supply tiles left is rejected with COLOR_EMPTY`, () => {
      let s = newGame(21, 0, n);
      for (let i = 0; i < 11 - n; i++) {
        s = act(s, { type: 'reveal', player: s.current, color: 2 });
        s = act(s, { type: 'sort', player: s.current, tile: s.pool[0] });
      }
      expect(supplyCounts(s)[2]).toBe(0);
      expect(s.phase).toBe('reveal');
      expectError(s, { type: 'reveal', player: s.current, color: 2 }, 'COLOR_EMPTY');
      expect(act(s, { type: 'reveal', player: s.current, color: 4 }).phase).toBe('clue');
    });
  }

  it('R-12 the revealed tile is chosen randomly among tiles of that color', () => {
    const drawn = new Set<number>();
    for (let seed = 1; seed <= 40; seed++) {
      const s = newGame(seed, 0);
      const next = act(s, { type: 'reveal', player: 0, color: 3 });
      drawn.add(next.pool.find((t) => !s.pool.includes(t))!);
    }
    expect(drawn.size).toBeGreaterThan(3);
  });

  it('R-13 COLOR_EMPTY in a hand-built state whose supply has a single color', () => {
    const s = buildState({ pool: [2, 4, 7, 9, 10], supply: [6, 11, 16], phase: 'reveal' }); // supply all green
    for (const color of [1, 2, 3, 4] as Color[]) expectError(s, { type: 'reveal', player: 0, color }, 'COLOR_EMPTY');
    expect(act(s, { type: 'reveal', player: 0, color: 0 }).supply).toHaveLength(2);
  });

  it('R-13 a color outside 0..4 is rejected with COLOR_EMPTY', () => {
    const s = newGame(5, 0);
    for (const color of [5, -1, 2.5]) {
      expectError(s, { type: 'reveal', player: 0, color: color as unknown as Color }, 'COLOR_EMPTY');
    }
  });

  for (const kind of ['sort', 'compare'] as const) {
    it(`R-14 after a ${kind.toUpperCase()} clue the turn passes: next seat, turn + 1, reveal phase`, () => {
      const s = inCluePhase();
      const next = act(
        s,
        kind === 'sort' ? { type: 'sort', player: 0, tile: s.pool[0] } : { type: 'compare', player: 0, tile: s.pool[0], slot: 3 },
      );
      expect(next.current).toBe(1);
      expect(next.turn).toBe(2);
      expect(next.phase).toBe('reveal');
    });
  }

  for (const n of PLAYER_COUNTS) {
    it(`R-14 [N=${n}] turns go seat + 1, wrapping around, over many turns`, () => {
      for (const start of seats(n)) {
        let s = newGame(33, start, n);
        for (let t = 1; t <= 3 * n + 1; t++) {
          expect(s.turn).toBe(t);
          expect(s.current).toBe((start + t - 1) % n);
          expect(s.phase).toBe('reveal');
          s = playTurn(s);
        }
      }
    });
  }
});

describe('Turn order with eliminated players', () => {
  it('R-38 [N=4] an eliminated seat is skipped: 0 -> 1 -> 3 -> 0 after seat 2 is out', () => {
    let s = newGame(40, 0, 4);
    s = act(s, { type: 'guess', player: 2, numbers: wrongGuess(s, 2) });
    expect(s.phase).toBe('reveal');
    expect(s.current).toBe(0);
    const order: PlayerId[] = [];
    for (let i = 0; i < 6; i++) {
      order.push(s.current);
      const turn = s.turn;
      s = playTurn(s);
      expect(s.turn).toBe(turn + 1);
    }
    expect(order).toEqual([0, 1, 3, 0, 1, 3]);
  });

  it('R-38 [N=4] two adjacent eliminated seats are both skipped (0 -> 3 -> 0)', () => {
    let s = buildState({ players: 4, pool: [2, 4, 6, 7, 9], current: 0, eliminated: [1, 2] });
    const order: PlayerId[] = [];
    for (let i = 0; i < 4; i++) {
      order.push(s.current);
      s = playTurn(s);
    }
    expect(order).toEqual([0, 3, 0, 3]);
  });

  it('R-38 [N=3] wrap-around skips an eliminated seat 0 (1 -> 2 -> 1)', () => {
    let s = buildState({ players: 3, pool: [2, 4, 6, 7, 9], current: 1, eliminated: [0] });
    const order: PlayerId[] = [];
    for (let i = 0; i < 4; i++) {
      order.push(s.current);
      expect(nextSeat(s, s.current)).toBe(s.current === 1 ? 2 : 1);
      s = playTurn(s);
    }
    expect(order).toEqual([1, 2, 1, 2]);
  });

  it('R-38 eliminated players never become current in random 3- and 4-player games', () => {
    for (const n of [3, 4]) {
      for (let seed = 1; seed <= 5; seed++) {
        let s = newGame(seed, 0, n);
        s = act(s, { type: 'guess', player: 1, numbers: wrongGuess(s, 1) });
        playRandom(s, mulberry32(seed), Infinity, (prev, _a, next) => {
          expect(next.players[next.current].eliminated).toBe(false);
          if (next.turn !== prev.turn) expect(next.current).toBe(nextSeat(prev, prev.current));
        });
      }
    }
  });
});
