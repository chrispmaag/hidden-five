import { describe, it, expect } from 'vitest';
import { createGame } from '../../src/engine/game';
import { MAX_PLAYERS, MIN_PLAYERS } from '../../src/engine/types';
import type { PlayerId } from '../../src/engine/types';
import {
  ALL_NAMES,
  ALL_NUMBERS,
  PLAYER_COUNTS,
  colorOf,
  mulberry32,
  namesFor,
  newGame,
  playRandom,
  seats,
  supplyCounts,
  tilePartition,
} from './helpers';

const SEEDS = Array.from({ length: 150 }, (_, i) => i + 1);
const sortedColors = (ns: number[]) => ns.map(colorOf).sort();

describe('Setup: player count', () => {
  it('R-37 MIN_PLAYERS is 2 and MAX_PLAYERS is 4', () => {
    expect(MIN_PLAYERS).toBe(2);
    expect(MAX_PLAYERS).toBe(4);
  });

  it('R-37 createGame rejects 0, 1 or 5 names', () => {
    for (const names of [[], ['Solo'], [...ALL_NAMES, 'Eve']]) {
      expect(() => createGame({ seed: 1, names }), `${names.length} names`).toThrow();
    }
  });

  for (const n of PLAYER_COUNTS) {
    it(`R-37 a ${n}-player game has seats 0..${n - 1} with the given names`, () => {
      const s = newGame(1, 0, n);
      expect(s.players).toHaveLength(n);
      expect(s.players.map((p) => p.id)).toEqual(seats(n));
      expect(s.players.map((p) => p.name)).toEqual(namesFor(n));
    });
  }
});

for (const n of PLAYER_COUNTS) {
  const S = 60 - 5 * n - 5;
  describe(`Setup (${n} players)`, () => {
    it(`R-05 [N=${n}] each player is dealt exactly one tile of each color`, () => {
      for (const seed of SEEDS) {
        for (const p of newGame(seed, 0, n).players) {
          expect(p.stand).toHaveLength(5);
          expect(sortedColors(p.stand)).toEqual([0, 1, 2, 3, 4]);
        }
      }
    });

    it(`R-05 [N=${n}] deals are random: different seeds give different stands`, () => {
      const deals = new Set(SEEDS.map((seed) => JSON.stringify(newGame(seed, 0, n).players.map((p) => p.stand))));
      expect(deals.size).toBeGreaterThan(SEEDS.length * 0.95);
    });

    it(`R-06 [N=${n}] every stand is strictly ascending (slot 0 smallest)`, () => {
      for (const seed of SEEDS) {
        for (const p of newGame(seed, 0, n).players) {
          for (let i = 1; i < 5; i++) expect(p.stand[i]).toBeGreaterThan(p.stand[i - 1]);
        }
      }
    });

    it(`R-07 [N=${n}] the pool starts with 5 face-up tiles, one per color`, () => {
      for (const seed of SEEDS) {
        const s = newGame(seed, 0, n);
        expect(s.pool).toHaveLength(5);
        expect(sortedColors(s.pool)).toEqual([0, 1, 2, 3, 4]);
      }
    });

    it(`R-08 [N=${n}] supply holds 60 - 5N - 5 = ${S} tiles, ${11 - n} per color, and all 60 tiles are partitioned`, () => {
      for (const seed of SEEDS) {
        const s = newGame(seed, 0, n);
        expect(s.supply).toHaveLength(S);
        expect(supplyCounts(s)).toEqual(Array(5).fill(11 - n));
        expect(tilePartition(s)).toEqual(ALL_NUMBERS);
      }
    });

    it(`R-08 [N=${n}] the 60-tile partition holds after every action of a full game`, () => {
      for (const seed of [3, 17]) {
        playRandom(newGame(seed, 0, n), mulberry32(seed), Infinity, (_p, _a, next) => {
          expect(tilePartition(next)).toEqual(ALL_NUMBERS);
        });
      }
    });

    it(`R-09 [N=${n}] game opens in reveal phase of turn 1 with no clues, guesses or winner`, () => {
      for (const seed of SEEDS.slice(0, 30)) {
        const s = newGame(seed, 0, n);
        expect(s.seed).toBe(seed);
        expect(s.phase).toBe('reveal');
        expect(s.turn).toBe(1);
        expect(s.winner).toBeNull();
        for (const p of s.players) {
          expect(p.clues).toEqual([]);
          expect(p.guessed).toBe(false);
          expect(p.eliminated).toBe(false);
        }
        // Every LogEntry type records an in-game event; none has happened yet.
        expect(s.log).toEqual([]);
      }
    });

    it(`R-09 [N=${n}] an explicit starting player is honored for every seat`, () => {
      for (const seat of seats(n)) {
        expect(createGame({ seed: 9, names: namesFor(n), startingPlayer: seat }).current).toBe(seat);
      }
    });

    it(`R-09 [N=${n}] without a given starting player it is seeded-random over all seats`, () => {
      const starters = SEEDS.map((seed) => createGame({ seed, names: namesFor(n) }).current);
      expect(new Set(starters)).toEqual(new Set<PlayerId>(seats(n)));
      for (const seed of SEEDS.slice(0, 20)) {
        expect(createGame({ seed, names: namesFor(n) }).current).toBe(createGame({ seed, names: namesFor(n) }).current);
      }
    });
  });
}
