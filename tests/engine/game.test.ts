import { describe, expect, it } from 'vitest';
import {
  applyAction,
  cloneState,
  createGame,
  isValidGuessFormat,
  legalIntents,
  nextPhase,
} from '../../src/engine/game';
import { colorOf, dotsOf } from '../../src/engine/tiles';
import { projectView } from '../../src/engine/view';
import type { Action, GameState, Result } from '../../src/engine/types';
import { POOL, STAND_A, STAND_B, makeState, standardState } from './fixtures';

function ok(res: Result): GameState {
  if (!res.ok) throw new Error(`expected ok, got ${res.code}: ${res.error}`);
  return res.state;
}

function expectError(res: Result, code: string): void {
  expect(res.ok).toBe(false);
  if (!res.ok) {
    expect(res.code).toBe(code);
    expect(typeof res.error).toBe('string');
  }
}

describe('createGame', () => {
  it('deals valid stands, pool and supply for many seeds', () => {
    for (let seed = 0; seed < 200; seed++) {
      const s = createGame({ seed, names: ['A', 'B'] });
      expect(s.seed).toBe(seed);
      expect(s.phase).toBe('reveal');
      expect(s.turn).toBe(1);
      expect(s.winner).toBeNull();
      expect(s.log).toEqual([]);
      expect([0, 1]).toContain(s.current);
      for (const p of s.players) {
        expect(p.stand).toHaveLength(5);
        expect([...p.stand].sort((a, b) => a - b)).toEqual(p.stand);
        expect(new Set(p.stand.map(colorOf)).size).toBe(5);
        expect(p.clues).toEqual([]);
        expect(p.guessed).toBe(false);
        expect(p.eliminated).toBe(false);
      }
      expect([...s.pool.map(colorOf)].sort()).toEqual([0, 1, 2, 3, 4]);
      expect(s.supply).toHaveLength(45);
      const all = [...s.players[0].stand, ...s.players[1].stand, ...s.pool, ...s.supply];
      expect(new Set(all).size).toBe(60);
      expect([...all].sort((a, b) => a - b)).toEqual(Array.from({ length: 60 }, (_, i) => i + 1));
      for (let c = 0; c < 5; c++) expect(s.supply.filter((n) => colorOf(n) === c)).toHaveLength(9);
    }
  });

  it('uses the given names and starting player', () => {
    const s = createGame({ seed: 3, names: ['Ann', 'Bob'], startingPlayer: 1 });
    expect(s.players.map((p) => p.name)).toEqual(['Ann', 'Bob']);
    expect(s.players.map((p) => p.id)).toEqual([0, 1]);
    expect(s.current).toBe(1);
    expect(createGame({ seed: 3, names: ['Ann', 'Bob'], startingPlayer: 0 }).current).toBe(0);
  });

  it('is deterministic by seed and varies across seeds', () => {
    expect(createGame({ seed: 99, names: ['A', 'B'] })).toEqual(createGame({ seed: 99, names: ['A', 'B'] }));
    const stands = new Set<string>();
    for (let seed = 0; seed < 20; seed++) stands.add(JSON.stringify(createGame({ seed, names: ['A', 'B'] }).players[0].stand));
    expect(stands.size).toBeGreaterThan(15);
  });

  it('picks both starting players across seeds', () => {
    const starters = new Set<number>();
    for (let seed = 0; seed < 50; seed++) starters.add(createGame({ seed, names: ['A', 'B'] }).current);
    expect(starters).toEqual(new Set([0, 1]));
  });

  it('produces a JSON-serialisable state', () => {
    const s = createGame({ seed: 5, names: ['A', 'B'] });
    expect(JSON.parse(JSON.stringify(s))).toEqual(s);
  });
});

describe('reveal', () => {
  it('moves a random supply tile of that color to the pool and enters clue phase', () => {
    const s0 = standardState();
    const s1 = ok(applyAction(s0, { type: 'reveal', player: 0, color: 2 }));
    expect(s1.pool).toHaveLength(6);
    const tile = s1.pool[5];
    expect(colorOf(tile)).toBe(2);
    expect(s0.supply).toContain(tile);
    expect(s1.supply).not.toContain(tile);
    expect(s1.supply).toHaveLength(s0.supply.length - 1);
    expect(s1.phase).toBe('clue');
    expect(s1.current).toBe(0);
    expect(s1.turn).toBe(1);
    expect(s1.rng).not.toBe(s0.rng);
    expect(s1.log).toEqual([{ type: 'reveal', turn: 1, player: 0, tile }]);
  });

  it('is deterministic given the rng state', () => {
    const s0 = standardState();
    const a = ok(applyAction(s0, { type: 'reveal', player: 0, color: 1 }));
    const b = ok(applyAction(s0, { type: 'reveal', player: 0, color: 1 }));
    expect(a).toEqual(b);
  });

  it('rejects an exhausted color with COLOR_EMPTY', () => {
    const s0 = makeState({ stands: [STAND_A, STAND_B], pool: POOL, supply: [2, 3, 4] });
    expectError(applyAction(s0, { type: 'reveal', player: 0, color: 0 }), 'COLOR_EMPTY');
    expectError(applyAction(s0, { type: 'reveal', player: 0, color: 7 as never }), 'COLOR_EMPTY');
    ok(applyAction(s0, { type: 'reveal', player: 0, color: 1 }));
  });

  it('rejects wrong player and wrong phase', () => {
    const s0 = standardState();
    expectError(applyAction(s0, { type: 'reveal', player: 1, color: 0 }), 'NOT_YOUR_TURN');
    const s1 = ok(applyAction(s0, { type: 'reveal', player: 0, color: 0 }));
    expectError(applyAction(s1, { type: 'reveal', player: 0, color: 1 }), 'WRONG_PHASE');
  });
});

describe('clues', () => {
  const inClue = (): GameState => standardState({ phase: 'clue' });

  it('sort records the notch and passes the turn', () => {
    // Player 0 stand 1,7,13,19,25. Tile 53 > all five → notch 5.
    const s = ok(applyAction(inClue(), { type: 'sort', player: 0, tile: 53 }));
    expect(s.players[0].clues).toEqual([{ kind: 'sort', tile: 53, notch: 5 }]);
    expect(s.pool).toEqual([51, 52, 54, 55]);
    expect(s.current).toBe(1);
    expect(s.turn).toBe(2);
    expect(s.phase).toBe('reveal');
    expect(s.log.at(-1)).toEqual({ type: 'sort', turn: 1, player: 0, tile: 53, notch: 5 });
  });

  it('sort notch counts stand numbers below the tile', () => {
    const s0 = makeState({ stands: [STAND_A, STAND_B], pool: [2, 14, 20, 21, 30], phase: 'clue' });
    const notches = [2, 14, 20, 30].map((tile) => {
      const s = ok(applyAction(s0, { type: 'sort', player: 0, tile }));
      return (s.players[0].clues[0] as { notch: number }).notch;
    });
    expect(notches).toEqual([1, 3, 4, 5]);
    const s1 = makeState({ stands: [STAND_A, STAND_B], pool: [2, 14, 20, 21, 30], phase: 'clue', current: 1 });
    const s = ok(applyAction(s1, { type: 'sort', player: 1, tile: 2 }));
    expect(s.players[1].clues[0]).toEqual({ kind: 'sort', tile: 2, notch: 0 });
  });

  it('compare records dots equality for the chosen slot', () => {
    for (let slot = 0; slot < 5; slot++) {
      const s = ok(applyAction(inClue(), { type: 'compare', player: 0, tile: 51, slot }));
      const same = dotsOf(51) === dotsOf(STAND_A[slot]);
      expect(s.players[0].clues).toEqual([{ kind: 'compare', tile: 51, slot, same }]);
      expect(s.log.at(-1)).toEqual({ type: 'compare', turn: 1, player: 0, tile: 51, slot, same });
      expect(s.current).toBe(1);
    }
    // Exercise both outcomes: STAND_A dots are [1, 2, 3, 1, 2]; dots(51) = dots(52) = 2.
    expect(STAND_A.map(dotsOf)).toEqual([1, 2, 3, 1, 2]);
    expect([dotsOf(51), dotsOf(52)]).toEqual([2, 2]);
    const same = ok(applyAction(inClue(), { type: 'compare', player: 0, tile: 52, slot: 1 }));
    expect(same.players[0].clues[0]).toMatchObject({ same: true });
    const diff = ok(applyAction(inClue(), { type: 'compare', player: 0, tile: 51, slot: 0 }));
    expect(diff.players[0].clues[0]).toMatchObject({ same: false });
  });

  it('rejects tiles not in the pool, bad slots, wrong phase and wrong player', () => {
    expectError(applyAction(inClue(), { type: 'sort', player: 0, tile: 2 }), 'TILE_NOT_IN_POOL');
    expectError(applyAction(inClue(), { type: 'compare', player: 0, tile: 2, slot: 0 }), 'TILE_NOT_IN_POOL');
    for (const slot of [-1, 5, 1.5, NaN]) {
      expectError(applyAction(inClue(), { type: 'compare', player: 0, tile: 51, slot }), 'BAD_SLOT');
    }
    expectError(applyAction(standardState(), { type: 'sort', player: 0, tile: 51 }), 'WRONG_PHASE');
    expectError(applyAction(standardState(), { type: 'compare', player: 0, tile: 51, slot: 0 }), 'WRONG_PHASE');
    expectError(applyAction(inClue(), { type: 'sort', player: 1, tile: 51 }), 'NOT_YOUR_TURN');
  });
});

describe('phase transitions', () => {
  it('skips the reveal (with a log entry) when the supply is empty but the pool is not', () => {
    const s0 = makeState({ stands: [STAND_A, STAND_B], pool: [51, 52], supply: [], phase: 'clue' });
    const s1 = ok(applyAction(s0, { type: 'sort', player: 0, tile: 51 }));
    expect(s1.phase).toBe('clue');
    expect(s1.current).toBe(1);
    expect(s1.log.at(-1)).toEqual({ type: 'skipReveal', turn: 2, player: 1 });
    const s2 = ok(applyAction(s1, { type: 'sort', player: 1, tile: 52 }));
    expect(s2.phase).toBe('mustGuess');
    expect(s2.current).toBe(0);
    expect(s2.turn).toBe(3);
  });

  it('only allows guesses in mustGuess', () => {
    const s = makeState({ stands: [STAND_A, STAND_B], pool: [], supply: [], phase: 'mustGuess' });
    expectError(applyAction(s, { type: 'reveal', player: 0, color: 0 }), 'WRONG_PHASE');
    expectError(applyAction(s, { type: 'sort', player: 0, tile: 51 }), 'WRONG_PHASE');
    expectError(applyAction(s, { type: 'compare', player: 0, tile: 51, slot: 0 }), 'WRONG_PHASE');
    expectError(applyAction(s, { type: 'sort', player: 1, tile: 51 }), 'NOT_YOUR_TURN');
    const won = ok(applyAction(s, { type: 'guess', player: 0, numbers: STAND_A }));
    expect(won.winner).toBe(0);
    // The non-current player may also guess in mustGuess.
    expect(ok(applyAction(s, { type: 'guess', player: 1, numbers: STAND_B })).winner).toBe(1);
  });

  it('nextPhase covers all three cases', () => {
    expect(nextPhase(3, 0)).toBe('reveal');
    expect(nextPhase(0, 2)).toBe('clue');
    expect(nextPhase(0, 0)).toBe('mustGuess');
  });

  it('a full game of reveal/sort only exhausts supply then pool, then forces a guess', () => {
    let s = createGame({ seed: 11, names: ['A', 'B'], startingPlayer: 0 });
    let turns = 0;
    while (s.phase !== 'mustGuess') {
      if (s.phase === 'reveal') {
        const color = [0, 1, 2, 3, 4].find((c) => s.supply.some((n) => colorOf(n) === c))!;
        s = ok(applyAction(s, { type: 'reveal', player: s.current, color: color as 0 }));
      }
      s = ok(applyAction(s, { type: 'sort', player: s.current, tile: s.pool[0] }));
      turns++;
      expect(turns).toBeLessThanOrEqual(50);
    }
    // 45 turns with a reveal, then 5 that only spend the pool.
    expect(turns).toBe(50);
    expect(s.turn).toBe(51);
    expect(s.log.filter((e) => e.type === 'skipReveal')).toHaveLength(5);
    expect(s.supply).toEqual([]);
    expect(s.pool).toEqual([]);
  });
});

describe('guess', () => {
  it('a correct guess wins immediately, even off-turn', () => {
    const s0 = standardState({ current: 0 });
    const s = ok(applyAction(s0, { type: 'guess', player: 1, numbers: STAND_B }));
    expect(s.winner).toBe(1);
    expect(s.phase).toBe('over');
    expect(s.players[1].guessed).toBe(true);
    expect(s.players[1].eliminated).toBe(false);
    expect(s.log.slice(-2)).toEqual([
      { type: 'guess', turn: 1, player: 1, numbers: STAND_B, correct: true },
      { type: 'end', turn: 1, winner: 1 },
    ]);
  });

  it('a wrong guess eliminates the guesser and the opponent wins', () => {
    const s0 = standardState({ phase: 'clue' });
    const wrong = [1, 7, 13, 19, 30];
    const s = ok(applyAction(s0, { type: 'guess', player: 0, numbers: wrong }));
    expect(s.players[0]).toMatchObject({ guessed: true, eliminated: true });
    expect(s.winner).toBe(1);
    expect(s.phase).toBe('over');
    expect(s.log.slice(-2)).toEqual([
      { type: 'guess', turn: 1, player: 0, numbers: wrong, correct: false },
      { type: 'end', turn: 1, winner: 1 },
    ]);
  });

  it('rejects malformed guesses without consuming the guess', () => {
    const s0 = standardState();
    const bad: unknown[] = [
      [1, 7, 13, 19],
      [1, 7, 13, 19, 25, 30],
      [7, 1, 13, 19, 25],
      [1, 1, 13, 19, 25],
      [0, 7, 13, 19, 25],
      [1, 7, 13, 19, 61],
      [1, 7, 13.5, 19, 25],
      ['1', 7, 13, 19, 25],
      'nope',
      null,
    ];
    for (const numbers of bad) {
      const res = applyAction(s0, { type: 'guess', player: 0, numbers: numbers as number[] });
      expectError(res, 'BAD_GUESS_FORMAT');
      expect(isValidGuessFormat(numbers)).toBe(false);
    }
    expect(s0.players[0].guessed).toBe(false);
    expect(isValidGuessFormat(STAND_A)).toBe(true);
  });

  it('ALREADY_GUESSED when a player who guessed tries again', () => {
    // In a 2-player game a guess always ends it, so construct the situation directly.
    const s0 = standardState();
    s0.players[0].guessed = true;
    expectError(applyAction(s0, { type: 'guess', player: 0, numbers: STAND_A }), 'ALREADY_GUESSED');
  });
});

describe('general errors and purity', () => {
  it('GAME_OVER for any action once the game is over', () => {
    const over = ok(applyAction(standardState(), { type: 'guess', player: 0, numbers: STAND_A }));
    const actions: Action[] = [
      { type: 'reveal', player: 0, color: 0 },
      { type: 'sort', player: 1, tile: 51 },
      { type: 'compare', player: 0, tile: 51, slot: 0 },
      { type: 'guess', player: 1, numbers: STAND_B },
    ];
    for (const a of actions) expectError(applyAction(over, a), 'GAME_OVER');
  });

  it('UNKNOWN_PLAYER for an invalid player id', () => {
    for (const player of [2, -1, '0', null]) {
      expectError(applyAction(standardState(), { type: 'reveal', player: player as 0, color: 0 }), 'UNKNOWN_PLAYER');
      expectError(applyAction(standardState(), { type: 'guess', player: player as 0, numbers: STAND_A }), 'UNKNOWN_PLAYER');
    }
  });

  it('never mutates the input state (success or failure)', () => {
    let s = createGame({ seed: 21, names: ['A', 'B'], startingPlayer: 0 });
    const attempts: ((st: GameState) => Action)[] = [
      (st) => ({ type: 'reveal', player: st.current, color: 0 }),
      (st) => ({ type: 'sort', player: st.current, tile: st.pool[0] }),
      (st) => ({ type: 'reveal', player: st.current, color: 3 }),
      (st) => ({ type: 'compare', player: st.current, tile: st.pool[1], slot: 2 }),
      (st) => ({ type: 'sort', player: st.current, tile: 999 }),
      (st) => ({ type: 'guess', player: 1, numbers: [1, 2, 3, 4, 5] }),
    ];
    for (const make of attempts) {
      const snapshot = JSON.stringify(s);
      const frozen = deepFreeze(cloneState(s));
      const res = applyAction(frozen, make(frozen));
      expect(JSON.stringify(s)).toBe(snapshot);
      if (res.ok) {
        expect(res.state).not.toBe(frozen);
        s = res.state;
      }
    }
  });

  it('cloneState produces an equal, unshared copy', () => {
    const s = standardState();
    const c = cloneState(s);
    expect(c).toEqual(s);
    c.players[0].stand.push(99);
    c.pool.pop();
    expect(s.players[0].stand).toHaveLength(5);
    expect(s.pool).toHaveLength(5);
  });
});

describe('legalIntents', () => {
  it('lists reveals for non-empty colors, clues for every pool tile, nothing off-turn', () => {
    const s = makeState({ stands: [STAND_A, STAND_B], pool: POOL, supply: [2, 4] });
    expect(legalIntents(projectView(s, 0))).toEqual([
      { type: 'reveal', color: 1 },
      { type: 'reveal', color: 3 },
    ]);
    expect(legalIntents(projectView(s, 1))).toEqual([]);
    const clue = standardState({ phase: 'clue' });
    const intents = legalIntents(projectView(clue, 0));
    expect(intents).toHaveLength(5 * 6);
    for (const i of intents) expect(applyAction(clue, { ...i, player: 0 } as Action).ok).toBe(true);
  });
});

function deepFreeze<T>(o: T): T {
  if (o && typeof o === 'object') {
    Object.freeze(o);
    for (const v of Object.values(o)) deepFreeze(v);
  }
  return o;
}
