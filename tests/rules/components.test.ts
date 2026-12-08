import { describe, it, expect } from 'vitest';
import { tileInfo, ALL_TILES } from '../../src/engine/tiles';
import { NOTCH_COUNT, STAND_SIZE, TILE_COUNT } from '../../src/engine/types';
import { ALL_NUMBERS, colorOf, dotsOf, mulberry32, newGame, playRandom } from './helpers';

describe('Components', () => {
  it('R-01 there are exactly 60 unique tiles numbered 1..60', () => {
    expect(TILE_COUNT).toBe(60);
    expect(ALL_TILES).toHaveLength(60);
    expect(ALL_TILES.map((t) => t.n).sort((a, b) => a - b)).toEqual(ALL_NUMBERS);
    for (const n of ALL_NUMBERS) expect(tileInfo(n).n).toBe(n);
  });

  it('R-01 ALL_TILES entries agree with tileInfo', () => {
    for (const t of ALL_TILES) expect(t).toEqual(tileInfo(t.n));
  });

  it('R-02 color is (n-1) % 5 and each color has 12 tiles', () => {
    const perColor = [0, 0, 0, 0, 0];
    for (const n of ALL_NUMBERS) {
      expect(tileInfo(n).color).toBe(colorOf(n));
      perColor[tileInfo(n).color]++;
    }
    expect(perColor).toEqual([12, 12, 12, 12, 12]);
  });

  it('R-03 dots follow ((2k + c) % 3) + 1 with k = floor((n-1)/5)', () => {
    for (const n of ALL_NUMBERS) expect(tileInfo(n).dots).toBe(dotsOf(n));
  });

  it('R-03 dot table is balanced: 20 tiles of each dot count, 4/4/4 per color', () => {
    const total: Record<number, number> = { 1: 0, 2: 0, 3: 0 };
    const byColor = [0, 1, 2, 3, 4].map(() => ({ 1: 0, 2: 0, 3: 0 }) as Record<number, number>);
    for (const t of ALL_TILES) {
      total[t.dots]++;
      byColor[t.color][t.dots]++;
    }
    expect(total).toEqual({ 1: 20, 2: 20, 3: 20 });
    for (const c of byColor) expect(c).toEqual({ 1: 4, 2: 4, 3: 4 });
  });

  it('R-04 stands have 5 slots and the sorting zone has 6 notches (sort answers stay in 0..5)', () => {
    expect(STAND_SIZE).toBe(5);
    expect(NOTCH_COUNT).toBe(6);
    const seen = new Set<number>();
    for (let seed = 1; seed <= 10; seed++) {
      playRandom(newGame(seed), mulberry32(seed), Infinity, (_prev, a, next) => {
        if (a.type !== 'sort') return;
        const clue = next.players[a.player].clues.at(-1)!;
        expect(clue.kind).toBe('sort');
        if (clue.kind === 'sort') {
          expect(clue.notch).toBeGreaterThanOrEqual(0);
          expect(clue.notch).toBeLessThanOrEqual(5);
          seen.add(clue.notch);
        }
      });
    }
    // Over 10 full games every notch should have been used at least once.
    expect([...seen].sort()).toEqual([0, 1, 2, 3, 4, 5]);
  });
});
