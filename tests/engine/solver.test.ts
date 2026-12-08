import { describe, expect, it } from 'vitest';
import { applyAction, createGame, intentToAction } from '../../src/engine/game';
import { candidateStands, possibleBySlot, seenNumbers, slotDomains } from '../../src/engine/solver';
import { colorOf, dotsOf } from '../../src/engine/tiles';
import { projectView } from '../../src/engine/view';
import { makeRng, pick, randInt } from '../../src/engine/rng';
import { legalIntents } from '../../src/engine/game';
import type { GameState, PlayerId, PlayerView } from '../../src/engine/types';
import { STAND_A, standardState } from './fixtures';

/** Brute force over all 5-tuples: the reference the fast solver must match. */
function bruteForce(v: PlayerView): number[][] {
  const seen = seenNumbers(v);
  const out: number[][] = [];
  const rec = (i: number, cur: number[]): void => {
    if (i === 5) {
      const ok = v.myClues.every((c) =>
        c.kind === 'sort'
          ? cur.filter((n) => n < c.tile).length === c.notch
          : (dotsOf(cur[c.slot]) === dotsOf(c.tile)) === c.same,
      );
      if (ok) out.push([...cur]);
      return;
    }
    for (let n = 1; n <= 60; n++) {
      if (colorOf(n) !== v.myStandColors[i] || seen.has(n)) continue;
      if (i > 0 && n <= cur[i - 1]) continue;
      rec(i + 1, [...cur, n]);
    }
  };
  rec(0, []);
  return out;
}

/** Plays random legal reveals/clues (no guesses) and yields every intermediate state. */
function randomPlay(seed: number, maxTurns: number, visit: (s: GameState) => void): void {
  let s = createGame({ seed, names: ['A', 'B'] });
  const rand = makeRng(seed + 1000);
  visit(s);
  for (let i = 0; i < maxTurns * 2 && s.phase !== 'mustGuess'; i++) {
    const intents = legalIntents(projectView(s, s.current));
    const res = applyAction(s, intentToAction(pick(rand, intents), s.current));
    if (!res.ok) throw new Error(res.error);
    s = res.state;
    visit(s);
  }
}

describe('solver', () => {
  it('excludes every visible tile and respects colors at the start', () => {
    const s = standardState();
    const v = projectView(s, 0);
    const domains = slotDomains(v);
    const seen = seenNumbers(v);
    domains.forEach((d, i) => {
      for (const n of d) {
        expect(colorOf(n)).toBe(v.myStandColors[i]);
        expect(seen.has(n)).toBe(false);
      }
    });
    const cands = candidateStands(v);
    expect(cands).toContainEqual(STAND_A);
    for (const c of cands) for (let i = 1; i < 5; i++) expect(c[i]).toBeGreaterThan(c[i - 1]);
  });

  it('applies sort and compare clues', () => {
    // Player 0's stand 1,7,13,19,25: notch 5 for tile 53 says all five numbers are < 53.
    const s0 = standardState({ phase: 'clue' });
    const r = applyAction(s0, { type: 'sort', player: 0, tile: 53 });
    if (!r.ok) throw new Error(r.error);
    const v = projectView(r.state, 0);
    for (const c of candidateStands(v)) expect(Math.max(...c)).toBeLessThan(53);
    expect(candidateStands(v)).toEqual(bruteForce(v));

    const r2 = applyAction(s0, { type: 'compare', player: 0, tile: 52, slot: 0 });
    if (!r2.ok) throw new Error(r2.error);
    const v2 = projectView(r2.state, 0);
    // Stand slot 0 is 1 (1 dot) and 52 has 2 dots, so the answer is "different".
    expect(r2.state.players[0].clues[0]).toMatchObject({ kind: 'compare', same: false });
    for (const c of candidateStands(v2)) expect(dotsOf(c[0])).not.toBe(dotsOf(52));
    expect(candidateStands(v2)).toEqual(bruteForce(v2));
  });

  it('matches brute force on random positions', () => {
    for (let seed = 0; seed < 12; seed++) {
      let k = 0;
      randomPlay(seed, 30, (s) => {
        if (k++ % 7 !== 0) return;
        for (const p of [0, 1] as PlayerId[]) {
          const v = projectView(s, p);
          expect(candidateStands(v)).toEqual(bruteForce(v));
        }
      });
    }
  });

  it('property: the true stand is always a candidate, for both players, over many seeds', () => {
    for (let seed = 0; seed < 60; seed++) {
      randomPlay(seed, 60, (s) => {
        for (const p of [0, 1] as PlayerId[]) {
          const v = projectView(s, p);
          const cands = candidateStands(v);
          expect(cands).toContainEqual(s.players[p].stand);
          const bySlot = possibleBySlot(v);
          s.players[p].stand.forEach((n, i) => expect(bySlot[i]).toContain(n));
        }
      });
    }
  });

  it('possibleBySlot is the per-slot union of candidates', () => {
    const rand = makeRng(5);
    randomPlay(77, 20, (s) => {
      if (randInt(rand, 4) !== 0) return;
      const v = projectView(s, 0);
      const cands = candidateStands(v);
      const expected = [0, 1, 2, 3, 4].map((i) => [...new Set(cands.map((c) => c[i]))].sort((a, b) => a - b));
      expect(possibleBySlot(v)).toEqual(expected);
    });
  });

  it('returns only the real stand once the game is over', () => {
    const r = applyAction(standardState(), { type: 'guess', player: 1, numbers: [26, 32, 38, 44, 50] });
    if (!r.ok) throw new Error(r.error);
    expect(candidateStands(projectView(r.state, 0))).toEqual([STAND_A]);
  });
});
