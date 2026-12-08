/**
 * Deduction solver: enumerates every assignment of numbers to my own stand
 * that is consistent with everything in my PlayerView.
 *
 * Constraints for slot i:
 *  - color(n) === myStandColors[i]
 *  - n is not visible anywhere (opponent stands, pool, either player's clue tiles)
 *  - strictly ascending across slots
 *  - COMPARE clue on slot i: (dots(n) === dots(tile)) === same
 *  - SORT clue (tile, notch): because the stand is ascending and the clue tile
 *    is never one of my numbers, "notch numbers are < tile" is equivalent to
 *    stand[j] < tile for j < notch and stand[j] > tile for j >= notch.
 *    So each sort clue becomes a per-slot upper/lower bound.
 * Per-slot domains are filtered first, then a DFS enforces ascending order.
 */
import { STAND_SIZE, type PlayerView } from './types';
import { dotsOf, tilesOfColor } from './tiles';

/** Every tile number this player can see somewhere on the table. */
export function seenNumbers(view: PlayerView): Set<number> {
  const seen = new Set<number>(view.pool);
  for (const c of view.myClues) seen.add(c.tile);
  for (const o of view.opponents) {
    for (const n of o.stand) seen.add(n);
    for (const c of o.clues) seen.add(c.tile);
  }
  return seen;
}

/** Numbers still possible for each slot, ignoring the ascending constraint between slots. */
export function slotDomains(view: PlayerView): number[][] {
  const seen = seenNumbers(view);
  const lo: number[] = Array(STAND_SIZE).fill(0);
  const hi: number[] = Array(STAND_SIZE).fill(Infinity);
  for (const c of view.myClues) {
    if (c.kind !== 'sort') continue;
    for (let j = 0; j < STAND_SIZE; j++) {
      if (j < c.notch) hi[j] = Math.min(hi[j], c.tile);
      else lo[j] = Math.max(lo[j], c.tile);
    }
  }
  return view.myStandColors.map((color, i) =>
    tilesOfColor(color).filter((n) => {
      if (seen.has(n) || n <= lo[i] || n >= hi[i]) return false;
      for (const c of view.myClues) {
        if (c.kind === 'compare' && c.slot === i && (dotsOf(n) === dotsOf(c.tile)) !== c.same) return false;
      }
      return true;
    }),
  );
}

/**
 * All stands consistent with the view, each strictly ascending, in
 * lexicographic order. Once the game is over the real stand is known.
 */
export function candidateStands(view: PlayerView): number[][] {
  const known = view.finalStands?.[view.me];
  if (known) return [[...known]];

  const domains = slotDomains(view);
  const out: number[][] = [];
  const cur: number[] = [];
  const dfs = (i: number, prev: number): void => {
    if (i === domains.length) {
      out.push([...cur]);
      return;
    }
    for (const n of domains[i]) {
      if (n <= prev) continue;
      // Every later slot needs at least one value above n; quick bound check.
      if (i + 1 < domains.length && !hasAbove(domains, i + 1, n)) break;
      cur.push(n);
      dfs(i + 1, n);
      cur.pop();
    }
  };
  dfs(0, 0);
  return out;
}

/** True if each slot from `from` onward still has a number > `min` (necessary condition). */
function hasAbove(domains: number[][], from: number, min: number): boolean {
  for (let j = from; j < domains.length; j++) {
    const d = domains[j];
    if (d.length === 0 || d[d.length - 1] <= min) return false;
  }
  return true;
}

/** Per slot, the sorted numbers that appear in at least one candidate stand. */
export function possibleBySlot(view: PlayerView): number[][] {
  const sets = view.myStandColors.map(() => new Set<number>());
  for (const cand of candidateStands(view)) cand.forEach((n, i) => sets[i].add(n));
  return sets.map((s) => [...s].sort((a, b) => a - b));
}

