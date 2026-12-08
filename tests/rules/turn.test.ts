import { describe, it, expect } from 'vitest';
import type { Color, GameState, PlayerId } from '../../src/engine/types';
import {
  act,
  buildState,
  colorOf,
  expectError,
  mulberry32,
  newGame,
  other,
  playRandom,
  supplyCounts,
} from './helpers';

const COLORS: Color[] = [0, 1, 2, 3, 4];

/** Fresh game advanced to the clue phase of turn 1 (player 0 to move). */
function inCluePhase(seed = 7): GameState {
  return act(newGame(seed, 0), { type: 'reveal', player: 0, color: 0 });
}

describe('Turn and Reveal', () => {
  it('R-10 only the current player may reveal', () => {
    for (const start of [0, 1] as PlayerId[]) {
      const s = newGame(5, start);
      expectError(s, { type: 'reveal', player: other(start), color: 0 }, 'NOT_YOUR_TURN');
    }
  });

  it('R-10 only the current player may ask a SORT or COMPARE clue', () => {
    const s = inCluePhase();
    const tile = s.pool[0];
    expectError(s, { type: 'sort', player: 1, tile }, 'NOT_YOUR_TURN');
    expectError(s, { type: 'compare', player: 1, tile, slot: 0 }, 'NOT_YOUR_TURN');
  });

  it('R-11 clues are rejected in the reveal phase with WRONG_PHASE', () => {
    const s = newGame(5, 0);
    expectError(s, { type: 'sort', player: 0, tile: s.pool[0] }, 'WRONG_PHASE');
    expectError(s, { type: 'compare', player: 0, tile: s.pool[0], slot: 2 }, 'WRONG_PHASE');
  });

  it('R-11 a second reveal in the clue phase is rejected with WRONG_PHASE', () => {
    const s = inCluePhase();
    for (const color of COLORS) expectError(s, { type: 'reveal', player: 0, color }, 'WRONG_PHASE');
  });

  it('R-12 reveal moves a supply tile of the chosen color into the pool and logs it', () => {
    for (let seed = 1; seed <= 20; seed++) {
      for (const color of COLORS) {
        const s = newGame(seed, 1);
        const next = act(s, { type: 'reveal', player: 1, color });
        const added = next.pool.filter((n) => !s.pool.includes(n));
        expect(added).toHaveLength(1);
        const tile = added[0];
        expect(colorOf(tile)).toBe(color);
        expect(s.supply).toContain(tile);
        expect(next.supply).not.toContain(tile);
        expect(next.supply).toHaveLength(s.supply.length - 1);
        expect(next.pool).toHaveLength(6);
        for (const n of s.pool) expect(next.pool).toContain(n);
        expect(next.log.at(-1)).toEqual({ type: 'reveal', turn: 1, player: 1, tile });
        // Phase advances; same player, same turn; stands and clues untouched.
        expect(next.phase).toBe('clue');
        expect(next.current).toBe(1);
        expect(next.turn).toBe(1);
        expect(next.players.map((p) => p.stand)).toEqual(s.players.map((p) => p.stand));
        expect(next.players.map((p) => p.clues)).toEqual(s.players.map((p) => p.clues));
      }
    }
  });

  it('R-12 the revealed tile is chosen randomly among tiles of that color', () => {
    const drawn = new Set<number>();
    for (let seed = 1; seed <= 40; seed++) {
      const s = newGame(seed, 0);
      const next = act(s, { type: 'reveal', player: 0, color: 3 });
      drawn.add(next.pool.find((n) => !s.pool.includes(n))!);
    }
    expect(drawn.size).toBeGreaterThan(3);
  });

  it('R-12 while the supply lasts the pool has 5 tiles at turn start and 6 during the clue step', () => {
    playRandom(newGame(11), mulberry32(11), Infinity, (_prev, _a, next) => {
      if (next.supply.length === 0) return;
      if (next.phase === 'reveal') expect(next.pool).toHaveLength(5);
      if (next.phase === 'clue') expect(next.pool).toHaveLength(6);
    });
  });

  it('R-13 revealing a color with no supply tiles left is rejected with COLOR_EMPTY', () => {
    // Reveal color 2 on every turn: 9 supply tiles of each color at the start.
    let s = newGame(21, 0);
    for (let i = 0; i < 9; i++) {
      s = act(s, { type: 'reveal', player: s.current, color: 2 });
      s = act(s, { type: 'sort', player: s.current, tile: s.pool[0] });
    }
    expect(supplyCounts(s)[2]).toBe(0);
    expect(s.phase).toBe('reveal');
    expectError(s, { type: 'reveal', player: s.current, color: 2 }, 'COLOR_EMPTY');
    // Another color is still fine.
    expect(act(s, { type: 'reveal', player: s.current, color: 4 }).phase).toBe('clue');
  });

  it('R-13 COLOR_EMPTY in a hand-built state whose supply has a single color', () => {
    const s = buildState({ pool: [1, 2, 4, 5, 7], supply: [6, 11, 16], phase: 'reveal' }); // supply all green
    for (const color of [1, 2, 3, 4] as Color[]) expectError(s, { type: 'reveal', player: 0, color }, 'COLOR_EMPTY');
    const next = act(s, { type: 'reveal', player: 0, color: 0 });
    expect(next.supply).toHaveLength(2);
  });

  it('R-13 a color outside 0..4 is rejected with COLOR_EMPTY', () => {
    const s = newGame(5, 0);
    for (const color of [5, -1, 2.5]) {
      expectError(s, { type: 'reveal', player: 0, color: color as unknown as Color }, 'COLOR_EMPTY');
    }
  });

  it('R-14 after a SORT clue the turn passes: other player, turn + 1, reveal phase', () => {
    const s = inCluePhase();
    const next = act(s, { type: 'sort', player: 0, tile: s.pool[0] });
    expect(next.current).toBe(1);
    expect(next.turn).toBe(2);
    expect(next.phase).toBe('reveal');
  });

  it('R-14 after a COMPARE clue the turn passes: other player, turn + 1, reveal phase', () => {
    const s = inCluePhase();
    const next = act(s, { type: 'compare', player: 0, tile: s.pool[0], slot: 3 });
    expect(next.current).toBe(1);
    expect(next.turn).toBe(2);
    expect(next.phase).toBe('reveal');
  });

  it('R-14 turns alternate strictly over many turns', () => {
    for (const start of [0, 1] as PlayerId[]) {
      let s = newGame(33, start);
      for (let t = 1; t <= 20; t++) {
        expect(s.turn).toBe(t);
        expect(s.current).toBe(t % 2 === 1 ? start : other(start));
        expect(s.phase).toBe('reveal');
        s = act(s, { type: 'reveal', player: s.current, color: (t % 5) as Color });
        s = act(s, { type: 'sort', player: s.current, tile: s.pool[s.pool.length - 1] });
      }
    }
  });
});
