import { describe, it, expect } from 'vitest';
import type { Action, GameState } from '../../src/engine/types';
import {
  ALL_NUMBERS,
  STAND_A,
  STAND_B,
  STAND_C,
  STAND_D,
  act,
  buildState,
  colorOf,
  dotsOf,
  expectError,
  mulberry32,
  newGame,
  notchOf,
  playRandom,
} from './helpers';

/** Fresh game in the clue phase of turn 1 (player 0 to move). */
function inCluePhase(seed = 7): GameState {
  return act(newGame(seed, 0), { type: 'reveal', player: 0, color: 1 });
}

const onStands = new Set([...STAND_A, ...STAND_B]);
const freeTiles = ALL_NUMBERS.filter((n) => !onStands.has(n));

describe('Clues (common)', () => {
  it('R-15 a clue tile must be in the pool (TILE_NOT_IN_POOL)', () => {
    const s = inCluePhase();
    const notInPool = [
      s.players[1].stand[0], // opponent's stand
      s.players[0].stand[0], // own stand
      s.supply[0], // face-down supply
      0,
      61,
    ];
    for (const tile of notInPool) {
      expectError(s, { type: 'sort', player: 0, tile }, 'TILE_NOT_IN_POOL');
      expectError(s, { type: 'compare', player: 0, tile, slot: 0 }, 'TILE_NOT_IN_POOL');
    }
  });

  it('R-15 a tile already used for a clue cannot be used again', () => {
    let s = inCluePhase();
    const used = s.pool[0];
    s = act(s, { type: 'sort', player: 0, tile: used });
    s = act(s, { type: 'reveal', player: 1, color: 0 });
    expectError(s, { type: 'sort', player: 1, tile: used }, 'TILE_NOT_IN_POOL');
    expectError(s, { type: 'compare', player: 1, tile: used, slot: 1 }, 'TILE_NOT_IN_POOL');
  });

  for (const kind of ['sort', 'compare'] as const) {
    it(`R-16 ${kind} clue tile leaves the pool and stays in the asker's clue area for the rest of the game`, () => {
      let s = inCluePhase(13);
      const tile = s.pool[2];
      const action: Action =
        kind === 'sort' ? { type: 'sort', player: 0, tile } : { type: 'compare', player: 0, tile, slot: 4 };
      const next = act(s, action);
      expect(next.pool).not.toContain(tile);
      expect(next.pool).toHaveLength(s.pool.length - 1);
      const mine = next.players[0].clues;
      expect(mine).toHaveLength(s.players[0].clues.length + 1);
      const clue = mine.at(-1)!;
      expect(clue.kind).toBe(kind);
      expect(clue.tile).toBe(tile);
      // Opponent's clue area is untouched.
      expect(next.players[1].clues).toEqual(s.players[1].clues);
      // Play on: the clue remains, unchanged, at the same index.
      const idx = mine.length - 1;
      const later = playRandom(next, mulberry32(5), 12);
      expect(later.players[0].clues[idx]).toEqual(clue);
      expect(later.pool).not.toContain(tile);
    });
  }

  it('R-16 clue areas keep the order clues were asked in (2-4 players)', () => {
    for (const n of [2, 3, 4]) {
      const asked: number[][] = [[], [], [], []];
      const end = playRandom(newGame(8, 0, n), mulberry32(8), Infinity, (_p, a) => {
        if (a.type === 'sort' || a.type === 'compare') asked[a.player].push(a.tile);
      });
      for (const p of end.players) expect(p.clues.map((c) => c.tile)).toEqual(asked[p.id]);
    }
  });

  it('R-16 [N=4] a clue never changes any other player\'s clue area', () => {
    let s = act(newGame(3, 2, 4), { type: 'reveal', player: 2, color: 1 });
    const before = s.players.map((p) => p.clues);
    s = act(s, { type: 'sort', player: 2, tile: s.pool[0] });
    for (const id of [0, 1, 3]) expect(s.players[id].clues).toEqual(before[id]);
    expect(s.players[2].clues).toHaveLength(1);
  });
});

describe('Clue: SORT', () => {
  // STAND_A = [8, 19, 27, 41, 55]; tiles chosen so each notch 0..5 is hit.
  const cases: [number, number][] = [
    [2, 0],
    [10, 1],
    [20, 2],
    [33, 3],
    [47, 4],
    [60, 5],
  ];
  for (const [tile, notch] of cases) {
    it(`R-17 sort places tile ${tile} in notch ${notch} = count of smaller stand numbers`, () => {
      const s = buildState({ pool: cases.map((c) => c[0]), phase: 'clue', current: 0, turn: 9 });
      const next = act(s, { type: 'sort', player: 0, tile });
      expect(next.players[0].clues.at(-1)).toEqual({ kind: 'sort', tile, notch });
      expect(next.log.at(-1)).toEqual({ type: 'sort', turn: 9, player: 0, tile, notch });
    });
  }

  it('R-17 sort answers are relative to the ASKER\'s stand (player 1)', () => {
    // STAND_B = [3, 14, 30, 36, 52]
    const s = buildState({ pool: [1, 20, 33, 40, 60], phase: 'clue', current: 1 });
    for (const [tile, notch] of [
      [1, 0],
      [20, 2],
      [33, 3],
      [40, 4],
      [60, 5],
    ]) {
      const next = act(s, { type: 'sort', player: 1, tile });
      expect(next.players[1].clues.at(-1)).toEqual({ kind: 'sort', tile, notch });
    }
  });

  it('R-17 every sort answer in random full 2-, 3- and 4-player games equals the oracle', () => {
    for (let seed = 1; seed <= 15; seed++) {
      playRandom(newGame(seed, 0, 2 + (seed % 3)), mulberry32(seed * 3), Infinity, (prev, a, next) => {
        if (a.type !== 'sort') return;
        const expected = notchOf(prev.players[a.player].stand, a.tile);
        expect(next.players[a.player].clues.at(-1)).toEqual({ kind: 'sort', tile: a.tile, notch: expected });
        // The sort entry may be followed by a skipReveal for the next turn (R-30).
        const newEntries = next.log.slice(prev.log.length);
        expect(newEntries[0]).toEqual({ type: 'sort', turn: prev.turn, player: a.player, tile: a.tile, notch: expected });
      });
    }
  });
});

describe('Clue: COMPARE', () => {
  for (let slot = 0; slot < 5; slot++) {
    it(`R-18 compare with slot ${slot} answers yes iff dot counts match (colors need not match)`, () => {
      const target = STAND_A[slot];
      // "yes" tile deliberately of a different color than the slot.
      const yes = freeTiles.find((n) => dotsOf(n) === dotsOf(target) && colorOf(n) !== colorOf(target))!;
      const no = freeTiles.find((n) => dotsOf(n) !== dotsOf(target))!;
      const s = buildState({ pool: [yes, no], phase: 'clue', current: 0, turn: 4 });
      const y = act(s, { type: 'compare', player: 0, tile: yes, slot });
      expect(y.players[0].clues.at(-1)).toEqual({ kind: 'compare', tile: yes, slot, same: true });
      expect(y.log.at(-1)).toEqual({ type: 'compare', turn: 4, player: 0, tile: yes, slot, same: true });
      const n = act(s, { type: 'compare', player: 0, tile: no, slot });
      expect(n.players[0].clues.at(-1)).toEqual({ kind: 'compare', tile: no, slot, same: false });
      expect(n.log.at(-1)).toEqual({ type: 'compare', turn: 4, player: 0, tile: no, slot, same: false });
    });
  }

  it('R-18 every compare answer in random full 2-, 3- and 4-player games equals the oracle', () => {
    for (let seed = 1; seed <= 15; seed++) {
      playRandom(newGame(seed, 0, 2 + (seed % 3)), mulberry32(seed * 5), Infinity, (prev, a, next) => {
        if (a.type !== 'compare') return;
        const same = dotsOf(a.tile) === dotsOf(prev.players[a.player].stand[a.slot]);
        expect(next.players[a.player].clues.at(-1)).toEqual({ kind: 'compare', tile: a.tile, slot: a.slot, same });
      });
    }
  });

  it('R-19 compare slot must be an integer 0..4 (BAD_SLOT)', () => {
    const s = inCluePhase();
    for (const slot of [-1, 5, 6, 1.5, Number.NaN]) {
      expectError(s, { type: 'compare', player: 0, tile: s.pool[0], slot }, 'BAD_SLOT');
    }
  });
});

describe('Who answers clues', () => {
  it('R-43 answers depend only on the asker\'s stand, not on who sits next to them', () => {
    const pool = [2, 10, 20, 33, 47, 60];
    const tables = [
      [STAND_A, STAND_B, STAND_C, STAND_D],
      [STAND_A, STAND_D, STAND_B, STAND_C],
      [STAND_A, STAND_C],
      [STAND_A, STAND_B, STAND_D],
    ];
    const answers = tables.map((stands) => {
      const s = buildState({ stands, pool, phase: 'clue', current: 0 });
      return pool.flatMap((tile) => [
        act(s, { type: 'sort', player: 0, tile }).players[0].clues.at(-1),
        act(s, { type: 'compare', player: 0, tile, slot: tile % 5 }).players[0].clues.at(-1),
      ]);
    });
    for (const a of answers.slice(1)) expect(a).toEqual(answers[0]);
  });
});
