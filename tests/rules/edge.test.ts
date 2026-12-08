import { describe, it, expect } from 'vitest';
import { createGame, applyAction } from '../../src/engine/game';
import type { Action, Color, GameState, PlayerId } from '../../src/engine/types';
import {
  PLAYER_COUNTS,
  STAND_A,
  STAND_B,
  act,
  buildState,
  clone,
  colorOf,
  deepFreeze,
  expectError,
  mulberry32,
  namesFor,
  newGame,
  playRandom,
  randomTurnAction,
  seats,
  wrongGuess,
} from './helpers';

describe('Edge cases: supply exhaustion', () => {
  it('R-30 when the supply runs out, the next turn starts in clue phase and logs skipReveal', () => {
    // Player 0 reveals the last supply tile, asks a clue; player 1's turn skips the reveal.
    let s = buildState({ pool: [1, 2, 4, 5, 7], supply: [6], phase: 'reveal', current: 0, turn: 45 });
    s = act(s, { type: 'reveal', player: 0, color: colorOf(6) });
    expect(s.supply).toEqual([]);
    expect(s.pool).toHaveLength(6);
    s = act(s, { type: 'sort', player: 0, tile: 6 });
    expect(s.current).toBe(1);
    expect(s.turn).toBe(46);
    expect(s.phase).toBe('clue');
    expect(s.log.at(-1)).toEqual({ type: 'skipReveal', turn: 46, player: 1 });
    expect(s.pool).toHaveLength(5);
    // Reveal is not possible in this turn.
    expectError(s, { type: 'reveal', player: 1, color: 0 }, 'WRONG_PHASE');
    // Pool shrinks by one each turn from now on.
    s = act(s, { type: 'compare', player: 1, tile: 1, slot: 0 });
    expect(s.pool).toHaveLength(4);
    expect(s.current).toBe(0);
    expect(s.turn).toBe(47);
    expect(s.phase).toBe('clue');
    expect(s.log.at(-1)).toEqual({ type: 'skipReveal', turn: 47, player: 0 });
  });

  it('R-31 when supply and pool are both empty the turn passes into mustGuess', () => {
    const s0 = buildState({ pool: [7], supply: [], phase: 'clue', current: 0, turn: 50 });
    const s = act(s0, { type: 'sort', player: 0, tile: 7 });
    expect(s.pool).toEqual([]);
    expect(s.phase).toBe('mustGuess');
    expect(s.current).toBe(1);
    expect(s.turn).toBe(51);
    expect(s.winner).toBeNull();
  });

  it('R-31 in mustGuess only guesses are legal (reveal / sort / compare are WRONG_PHASE)', () => {
    const s = buildState({ pool: [], supply: [], phase: 'mustGuess', current: 1, turn: 51 });
    for (const color of [0, 1, 2, 3, 4] as Color[]) expectError(s, { type: 'reveal', player: 1, color }, 'WRONG_PHASE');
    expectError(s, { type: 'sort', player: 1, tile: 7 }, 'WRONG_PHASE');
    expectError(s, { type: 'compare', player: 1, tile: 7, slot: 0 }, 'WRONG_PHASE');
  });

  it('R-31 in mustGuess the current player guessing wrong hands the win to the opponent', () => {
    const s = buildState({ pool: [], supply: [], phase: 'mustGuess', current: 1, turn: 51 });
    const over = act(s, { type: 'guess', player: 1, numbers: STAND_A });
    expect(over.phase).toBe('over');
    expect(over.winner).toBe(0);
  });

  it('R-31 in mustGuess the non-current player may still guess (and win)', () => {
    const s = buildState({ pool: [], supply: [], phase: 'mustGuess', current: 1, turn: 51 });
    const over = act(s, { type: 'guess', player: 0, numbers: STAND_A });
    expect(over.winner).toBe(0);
    const over2 = act(s, { type: 'guess', player: 1, numbers: STAND_B });
    expect(over2.winner).toBe(1);
  });

  for (const n of PLAYER_COUNTS) {
    const S = 60 - 5 * n - 5;
    it(`R-32 [N=${n}] a full game has ${S} reveal turns, 5 clue-only turns, then mustGuess on turn ${S + 6}`, () => {
      for (const start of seats(n)) {
        const seed = 10 * n + start;
        const phaseAtTurnStart: Record<number, string> = {};
        const s0 = createGame({ seed, names: namesFor(n), startingPlayer: start });
        phaseAtTurnStart[1] = s0.phase;
        const end = playRandom(s0, mulberry32(seed + 100), Infinity, (prev, _a, next) => {
          if (next.turn !== prev.turn) phaseAtTurnStart[next.turn] = next.phase;
        });
        const seatOfTurn = (t: number) => (start + t - 1) % n;
        expect(end.phase).toBe('mustGuess');
        expect(end.turn).toBe(S + 6);
        expect(end.current).toBe(seatOfTurn(S + 6));
        expect(end.supply).toEqual([]);
        expect(end.pool).toEqual([]);
        expect(end.players.map((p) => p.clues.length).reduce((x, y) => x + y)).toBe(S + 5);
        for (const p of end.players) {
          const turnsTaken = Array.from({ length: S + 5 }, (_, i) => i + 1).filter((t) => seatOfTurn(t) === p.id).length;
          expect(p.clues).toHaveLength(turnsTaken);
        }
        const count = (t: string) => end.log.filter((e) => e.type === t).length;
        expect(count('reveal')).toBe(S);
        expect(count('sort') + count('compare')).toBe(S + 5);
        expect(count('guess')).toBe(0);
        const skips = end.log.filter((e) => e.type === 'skipReveal');
        expect(skips.map((e) => e.turn)).toEqual([S + 1, S + 2, S + 3, S + 4, S + 5]);
        for (const e of skips) expect(e.player).toBe(seatOfTurn(e.turn));
        for (let t = 1; t <= S; t++) expect(phaseAtTurnStart[t], `turn ${t}`).toBe('reveal');
        for (let t = S + 1; t <= S + 5; t++) expect(phaseAtTurnStart[t], `turn ${t}`).toBe('clue');
        expect(phaseAtTurnStart[S + 6]).toBe('mustGuess');
      }
    });
  }

  it('R-42 [N=3] the forced guess passes along on each wrong guess until one player is left', () => {
    let s = buildState({ players: 3, pool: [], supply: [], phase: 'mustGuess', current: 1, turn: 46 });
    s = act(s, { type: 'guess', player: 1, numbers: wrongGuess(s, 1) });
    expect(s.phase).toBe('mustGuess');
    expect(s.current).toBe(2);
    expect(s.turn).toBe(47);
    expect(s.winner).toBeNull();
    expect(s.log.some((e) => e.type === 'skipReveal')).toBe(false);
    expectError(s, { type: 'sort', player: 2, tile: 7 }, 'WRONG_PHASE');
    s = act(s, { type: 'guess', player: 2, numbers: wrongGuess(s, 2) });
    expect(s.phase).toBe('over');
    expect(s.winner).toBe(0);
  });

  it('R-42 [N=4] the chain skips eliminated seats and stops at a correct guess', () => {
    // Seat 1 is already out; seats 0, 2, 3 remain.
    let s = buildState({ players: 4, pool: [], supply: [], phase: 'mustGuess', current: 0, turn: 41, eliminated: [1] });
    s = act(s, { type: 'guess', player: 0, numbers: wrongGuess(s, 0) });
    expect([s.phase, s.current, s.turn]).toEqual(['mustGuess', 2, 42]); // seat 1 skipped
    s = act(s, { type: 'guess', player: 2, numbers: [...s.players[2].stand] });
    expect(s.phase).toBe('over');
    expect(s.winner).toBe(2);
  });

  for (const n of [3, 4]) {
    it(`R-42 [N=${n}] a random full game ending in a chain of wrong forced guesses always ends with the last player winning`, () => {
      for (let seed = 1; seed <= 3; seed++) {
        let s = playRandom(newGame(seed, 0, n), mulberry32(seed));
        expect(s.phase).toBe('mustGuess');
        const order: PlayerId[] = [];
        while (s.phase === 'mustGuess') {
          order.push(s.current);
          s = act(s, { type: 'guess', player: s.current, numbers: wrongGuess(s, s.current) });
        }
        expect(order).toHaveLength(n - 1);
        expect(s.phase).toBe('over');
        const survivors = s.players.filter((p) => !p.eliminated).map((p) => p.id);
        expect(survivors).toEqual([s.winner]);
        expect(s.log.at(-1)).toMatchObject({ type: 'end', winner: s.winner });
      }
    });
  }
});

describe('Edge cases: errors', () => {
  it('R-33 [N=3] a seat number >= N is UNKNOWN_PLAYER', () => {
    const s = newGame(3, 0, 3);
    expectError(s, { type: 'guess', player: 3, numbers: [1, 2, 3, 4, 5] }, 'UNKNOWN_PLAYER');
    expectError(s, { type: 'reveal', player: 3, color: 0 }, 'UNKNOWN_PLAYER');
  });

  it('R-33 an action from an unknown player is UNKNOWN_PLAYER', () => {
    const reveal = newGame(3, 0);
    const clue = act(reveal, { type: 'reveal', player: 0, color: 0 });
    for (const bad of [2, 3, 4, -1, 0.5]) {
      const player = bad as unknown as PlayerId;
      expectError(reveal, { type: 'reveal', player, color: 0 }, 'UNKNOWN_PLAYER');
      expectError(clue, { type: 'sort', player, tile: clue.pool[0] }, 'UNKNOWN_PLAYER');
      expectError(clue, { type: 'compare', player, tile: clue.pool[0], slot: 0 }, 'UNKNOWN_PLAYER');
      expectError(reveal, { type: 'guess', player, numbers: reveal.players[0].stand }, 'UNKNOWN_PLAYER');
    }
  });

  it('R-34 GAME_OVER takes precedence over UNKNOWN_PLAYER', () => {
    const s = newGame(3, 0);
    const over = act(s, { type: 'guess', player: 0, numbers: s.players[0].stand });
    expectError(over, { type: 'reveal', player: 2 as unknown as PlayerId, color: 0 }, 'GAME_OVER');
  });

  it('R-34 UNKNOWN_PLAYER takes precedence over turn and phase errors', () => {
    const clue = act(newGame(3, 0), { type: 'reveal', player: 0, color: 0 });
    expectError(clue, { type: 'reveal', player: 5 as unknown as PlayerId, color: 0 }, 'UNKNOWN_PLAYER');
  });

  it('R-34 GAME_OVER takes precedence over turn, phase, argument and format errors', () => {
    const s = newGame(3, 0);
    const over = act(s, { type: 'guess', player: 1, numbers: s.players[1].stand });
    expectError(over, { type: 'reveal', player: 1, color: 0 }, 'GAME_OVER'); // would be NOT_YOUR_TURN
    expectError(over, { type: 'sort', player: 0, tile: 999 }, 'GAME_OVER'); // would be WRONG_PHASE / TILE_NOT_IN_POOL
    expectError(over, { type: 'compare', player: 0, tile: over.pool[0], slot: 9 }, 'GAME_OVER');
    expectError(over, { type: 'guess', player: 0, numbers: [1, 2] }, 'GAME_OVER'); // would be BAD_GUESS_FORMAT
  });

  it('R-34 NOT_YOUR_TURN takes precedence over WRONG_PHASE and argument errors', () => {
    const reveal = newGame(3, 0);
    const clue = act(reveal, { type: 'reveal', player: 0, color: 0 });
    expectError(reveal, { type: 'sort', player: 1, tile: reveal.pool[0] }, 'NOT_YOUR_TURN');
    expectError(clue, { type: 'reveal', player: 1, color: 0 }, 'NOT_YOUR_TURN');
    expectError(clue, { type: 'sort', player: 1, tile: 999 }, 'NOT_YOUR_TURN');
    expectError(clue, { type: 'compare', player: 1, tile: clue.pool[0], slot: 9 }, 'NOT_YOUR_TURN');
    const mg = buildState({ pool: [], supply: [], phase: 'mustGuess', current: 1 });
    expectError(mg, { type: 'reveal', player: 0, color: 0 }, 'NOT_YOUR_TURN');
  });

  it('R-34 WRONG_PHASE takes precedence over argument errors', () => {
    const reveal = newGame(3, 0);
    expectError(reveal, { type: 'sort', player: 0, tile: 999 }, 'WRONG_PHASE');
    expectError(reveal, { type: 'compare', player: 0, tile: reveal.pool[0], slot: 9 }, 'WRONG_PHASE');
    const noGreen = buildState({ pool: [1, 2], supply: [7, 12], phase: 'clue', current: 0 });
    expectError(noGreen, { type: 'reveal', player: 0, color: 0 }, 'WRONG_PHASE'); // would also be COLOR_EMPTY
  });

  it('R-34 TILE_NOT_IN_POOL takes precedence over BAD_SLOT', () => {
    const clue = act(newGame(3, 0), { type: 'reveal', player: 0, color: 0 });
    expectError(clue, { type: 'compare', player: 0, tile: 999, slot: 9 }, 'TILE_NOT_IN_POOL');
  });

  it('R-34 an unknown action type from untyped input is rejected with WRONG_PHASE', () => {
    const s = newGame(3, 0);
    expectError(s, { type: 'cheat', player: 0 } as unknown as Action, 'WRONG_PHASE');
  });

  it('R-34 ALREADY_GUESSED takes precedence over BAD_GUESS_FORMAT', () => {
    const base = buildState({ pool: [1, 2, 4, 5, 7] });
    const s: GameState = { ...base, players: base.players.map((p) => (p.id === 0 ? { ...p, guessed: true } : p)) };
    expectError(s, { type: 'guess', player: 0, numbers: [5, 4] }, 'ALREADY_GUESSED');
  });
});

describe('Engine guarantees', () => {
  it('R-35 applyAction never mutates its input (deep-frozen states through a full game, incl. errors)', () => {
    for (const [seed, n] of [[1, 2], [2, 3], [3, 4]]) {
      const rand = mulberry32(seed);
      let s = deepFreeze(newGame(seed, 0, n));
      while (s.phase === 'reveal' || s.phase === 'clue') {
        const snapshot = JSON.stringify(s);
        // A few rejected actions first: must not touch the state either.
        for (const bad of [
          { type: 'reveal', player: (s.current + 1) % n, color: 0 },
          { type: 'compare', player: s.current, tile: 999, slot: 0 },
          { type: 'guess', player: 0, numbers: [1] },
        ] as Action[]) {
          expect(applyAction(s, bad).ok).toBe(false);
        }
        const r = applyAction(s, randomTurnAction(s, rand));
        expect(r.ok).toBe(true);
        expect(JSON.stringify(s)).toBe(snapshot);
        if (!r.ok) break;
        expect(r.state).not.toBe(s);
        s = deepFreeze(r.state);
      }
      // Wrong (eliminating) and ending guesses on frozen states.
      const snapshot = JSON.stringify(s);
      const r1 = applyAction(s, { type: 'guess', player: s.current, numbers: wrongGuess(s, s.current) });
      expect(r1.ok).toBe(true);
      expect(JSON.stringify(s)).toBe(snapshot);
      const r = applyAction(s, { type: 'guess', player: 0, numbers: [...s.players[0].stand] });
      expect(r.ok).toBe(true);
      expect(JSON.stringify(s)).toBe(snapshot);
    }
  });

  it('R-35 a rejected action returns {ok:false, code, error} with a readable message', () => {
    const r = applyAction(newGame(1, 0), { type: 'reveal', player: 1, color: 0 });
    expect(r).toMatchObject({ ok: false, code: 'NOT_YOUR_TURN' });
    if (!r.ok) expect(r.error.trim().length).toBeGreaterThan(3);
  });

  it('R-36 createGame is deterministic for the same options', () => {
    for (const n of PLAYER_COUNTS) {
      for (let seed = 1; seed <= 20; seed++) {
        const names = namesFor(n);
        expect(createGame({ seed, names })).toEqual(createGame({ seed, names }));
        expect(createGame({ seed, names, startingPlayer: 1 })).toEqual(createGame({ seed, names, startingPlayer: 1 }));
      }
    }
  });

  it('R-36 the same action sequence from the same state gives identical results (including reveal draws)', () => {
    for (const [seed, n] of [[4, 2], [5, 3], [6, 4]]) {
      const actions: Action[] = [];
      const first = playRandom(newGame(seed, 0, n), mulberry32(seed), Infinity, (_p, a) => actions.push(a));
      let replay = newGame(seed, 0, n);
      for (const a of actions) replay = act(replay, a);
      expect(replay).toEqual(first);
      // Also from a structurally cloned start (no shared references needed).
      let replay2 = clone(newGame(seed, 0, n));
      for (const a of actions) replay2 = act(replay2, a);
      expect(replay2).toEqual(first);
    }
  });
});
