import { describe, it, expect } from 'vitest';
import { createGame } from '../../src/engine/game';
import {
  ALL_NUMBERS,
  NAMES,
  colorOf,
  mulberry32,
  newGame,
  playRandom,
  supplyCounts,
  tilePartition,
} from './helpers';

const SEEDS = Array.from({ length: 200 }, (_, i) => i + 1);
const sortedColors = (ns: number[]) => ns.map(colorOf).sort();

describe('Setup', () => {
  it('R-05 each player is dealt exactly one tile of each color', () => {
    for (const seed of SEEDS) {
      const s = newGame(seed);
      expect(s.players).toHaveLength(2);
      for (const p of s.players) {
        expect(p.stand).toHaveLength(5);
        expect(sortedColors(p.stand)).toEqual([0, 1, 2, 3, 4]);
      }
    }
  });

  it('R-05 deals are random: different seeds give different stands', () => {
    const deals = new Set(SEEDS.map((seed) => JSON.stringify(newGame(seed).players.map((p) => p.stand))));
    expect(deals.size).toBeGreaterThan(SEEDS.length * 0.95);
  });

  it('R-06 every stand is strictly ascending (slot 0 smallest)', () => {
    for (const seed of SEEDS) {
      for (const p of newGame(seed).players) {
        for (let i = 1; i < 5; i++) expect(p.stand[i]).toBeGreaterThan(p.stand[i - 1]);
      }
    }
  });

  it('R-07 the pool starts with 5 face-up tiles, one per color', () => {
    for (const seed of SEEDS) {
      const s = newGame(seed);
      expect(s.pool).toHaveLength(5);
      expect(sortedColors(s.pool)).toEqual([0, 1, 2, 3, 4]);
    }
  });

  it('R-08 the supply holds the other 45 tiles, 9 per color, and all 60 tiles are partitioned', () => {
    for (const seed of SEEDS) {
      const s = newGame(seed);
      expect(s.supply).toHaveLength(45);
      expect(supplyCounts(s)).toEqual([9, 9, 9, 9, 9]);
      expect(tilePartition(s)).toEqual(ALL_NUMBERS);
    }
  });

  it('R-08 the 60-tile partition holds after every action of a full game', () => {
    for (const seed of [3, 17, 99]) {
      playRandom(newGame(seed), mulberry32(seed), Infinity, (_p, _a, next) => {
        expect(tilePartition(next)).toEqual(ALL_NUMBERS);
      });
    }
  });

  it('R-09 game opens in reveal phase of turn 1 with no clues, guesses or winner', () => {
    for (const seed of SEEDS.slice(0, 50)) {
      const s = newGame(seed);
      expect(s.seed).toBe(seed);
      expect(s.phase).toBe('reveal');
      expect(s.turn).toBe(1);
      expect(s.winner).toBeNull();
      expect(s.players.map((p) => p.name)).toEqual(NAMES);
      expect(s.players.map((p) => p.id)).toEqual([0, 1]);
      for (const p of s.players) {
        expect(p.clues).toEqual([]);
        expect(p.guessed).toBe(false);
        expect(p.eliminated).toBe(false);
      }
      // Every LogEntry type records an in-game event; none has happened yet.
      expect(s.log).toEqual([]);
    }
  });

  it('R-09 an explicit starting player is honored', () => {
    for (const seed of SEEDS.slice(0, 20)) {
      expect(createGame({ seed, names: NAMES, startingPlayer: 0 }).current).toBe(0);
      expect(createGame({ seed, names: NAMES, startingPlayer: 1 }).current).toBe(1);
    }
  });

  it('R-09 without a given starting player it is seeded-random (both seats occur, same seed same seat)', () => {
    const starters = SEEDS.map((seed) => createGame({ seed, names: NAMES }).current);
    expect(new Set(starters)).toEqual(new Set([0, 1]));
    for (const seed of SEEDS.slice(0, 20)) {
      expect(createGame({ seed, names: NAMES }).current).toBe(createGame({ seed, names: NAMES }).current);
    }
  });
});
