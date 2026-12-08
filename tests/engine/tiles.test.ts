import { describe, expect, it } from 'vitest';
import { ALL_TILES, colorOf, dotsOf, isTileNumber, tileInfo, tilesOfColor } from '../../src/engine/tiles';
import { COLORS } from '../../src/engine/types';
import { makeRng, nextRandom, seedToState } from '../../src/engine/rng';

describe('tiles', () => {
  it('has 60 tiles numbered 1..60', () => {
    expect(ALL_TILES).toHaveLength(60);
    expect(ALL_TILES.map((t) => t.n)).toEqual(Array.from({ length: 60 }, (_, i) => i + 1));
  });

  it('computes color and dots from the formulas', () => {
    for (const t of ALL_TILES) {
      const k = Math.floor((t.n - 1) / 5);
      expect(t.color).toBe((t.n - 1) % 5);
      expect(t.dots).toBe((k % 3) + 1);
      expect(colorOf(t.n)).toBe(t.color);
      expect(dotsOf(t.n)).toBe(t.dots);
    }
    expect(tileInfo(1)).toEqual({ n: 1, color: 0, dots: 1 });
    expect(tileInfo(2)).toEqual({ n: 2, color: 1, dots: 1 });
    expect(tileInfo(6)).toEqual({ n: 6, color: 0, dots: 2 });
    expect(tileInfo(11)).toEqual({ n: 11, color: 0, dots: 3 });
    expect(tileInfo(60)).toEqual({ n: 60, color: 4, dots: 3 });
  });

  it('has 20 tiles of each dot count', () => {
    for (const d of [1, 2, 3]) expect(ALL_TILES.filter((t) => t.dots === d)).toHaveLength(20);
  });

  it('has 12 tiles per color, split 4/4/4 by dots', () => {
    for (const c of COLORS) {
      const ofColor = ALL_TILES.filter((t) => t.color === c);
      expect(ofColor).toHaveLength(12);
      expect(tilesOfColor(c)).toEqual(ofColor.map((t) => t.n));
      for (const d of [1, 2, 3]) expect(ofColor.filter((t) => t.dots === d)).toHaveLength(4);
    }
  });

  it('validates tile numbers', () => {
    expect(isTileNumber(1)).toBe(true);
    expect(isTileNumber(60)).toBe(true);
    for (const bad of [0, 61, 1.5, NaN, '3', null]) expect(isTileNumber(bad)).toBe(false);
    expect(() => tileInfo(0)).toThrow(RangeError);
  });
});

describe('rng', () => {
  it('is deterministic and in [0,1)', () => {
    const a = makeRng(42);
    const b = makeRng(42);
    for (let i = 0; i < 1000; i++) {
      const v = a();
      expect(v).toBe(b());
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });

  it('nextRandom is pure and keeps a uint32 state', () => {
    const s = seedToState(7);
    expect(nextRandom(s)).toEqual(nextRandom(s));
    const [, next] = nextRandom(s);
    expect(Number.isInteger(next)).toBe(true);
    expect(next).toBeGreaterThanOrEqual(0);
    expect(next).toBeLessThan(2 ** 32);
  });

  it('different seeds give different streams', () => {
    expect(makeRng(1)()).not.toBe(makeRng(2)());
  });
});
