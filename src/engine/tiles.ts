/**
 * Tile helpers. A tile is fully determined by its number n (1..60):
 *   color = (n - 1) % 5
 *   dots  = ((2k + color) % 3) + 1, with k = floor((n - 1) / 5)
 * Every color therefore has 12 tiles (4 of each dot count), and each dot
 * count appears on 20 tiles overall.
 */
import { COLORS, TILE_COUNT, type Color, type Dots, type Tile } from './types';

/** True if `n` is an integer tile number in 1..60. */
export function isTileNumber(n: unknown): n is number {
  return typeof n === 'number' && Number.isInteger(n) && n >= 1 && n <= TILE_COUNT;
}

export function colorOf(n: number): Color {
  return ((n - 1) % 5) as Color;
}

export function dotsOf(n: number): Dots {
  const k = Math.floor((n - 1) / 5);
  return (((2 * k + colorOf(n)) % 3) + 1) as Dots;
}

export function tileInfo(n: number): Tile {
  if (!isTileNumber(n)) throw new RangeError(`Not a tile number: ${n}`);
  return { n, color: colorOf(n), dots: dotsOf(n) };
}

/** All 60 tiles, ordered by number. */
export const ALL_TILES: readonly Tile[] = Object.freeze(
  Array.from({ length: TILE_COUNT }, (_, i) => Object.freeze(tileInfo(i + 1))),
);

/** Tile numbers of one color, ascending (12 of them). */
export function tilesOfColor(color: Color): number[] {
  return ALL_TILES.filter((t) => t.color === color).map((t) => t.n);
}

/** Valid color index 0..4. */
export function isColor(c: unknown): c is Color {
  return typeof c === 'number' && (COLORS as readonly number[]).includes(c);
}
