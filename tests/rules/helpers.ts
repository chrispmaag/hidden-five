/**
 * Shared helpers for the rules conformance suite (docs/RULES.md).
 *
 * Only the public engine API is imported. The tile oracle below is an
 * independent re-implementation of R-02/R-03 so that the engine is checked
 * against the spec, not against itself.
 */
import { expect } from 'vitest';
import { createGame, applyAction } from '../../src/engine/game';
import type {
  Action,
  Clue,
  Color,
  GameState,
  Phase,
  PlayerId,
  RuleErrorCode,
} from '../../src/engine/types';

// ---------------------------------------------------------------------------
// Oracle (R-02, R-03)
// ---------------------------------------------------------------------------

export const ALL_NUMBERS: number[] = Array.from({ length: 60 }, (_, i) => i + 1);

export function colorOf(n: number): Color {
  return ((n - 1) % 5) as Color;
}

export function dotsOf(n: number): number {
  const c = (n - 1) % 5;
  const k = Math.floor((n - 1) / 5);
  return ((2 * k + c) % 3) + 1;
}

export function notchOf(stand: number[], tile: number): number {
  return stand.filter((s) => s < tile).length;
}

// ---------------------------------------------------------------------------
// Game helpers
// ---------------------------------------------------------------------------

export const NAMES: [string, string] = ['Ann', 'Bob'];

export function newGame(seed = 1, startingPlayer: PlayerId = 0): GameState {
  return createGame({ seed, names: NAMES, startingPlayer });
}

export function other(p: PlayerId): PlayerId {
  return (p === 0 ? 1 : 0) as PlayerId;
}

/** Apply an action that must succeed; throws with the engine's error otherwise. */
export function act(state: GameState, action: Action): GameState {
  const r = applyAction(state, action);
  if (!r.ok) {
    throw new Error(`expected ok for ${JSON.stringify(action)}, got ${r.code}: ${r.error}`);
  }
  return r.state;
}

/** Assert an action is rejected with `code`, carries a message, and leaves the input untouched. */
export function expectError(state: GameState, action: Action, code: RuleErrorCode): void {
  const before = JSON.stringify(state);
  const r = applyAction(state, action);
  expect(r.ok, `expected ${code} for ${JSON.stringify(action)}`).toBe(false);
  if (!r.ok) {
    expect(r.code).toBe(code);
    expect(typeof r.error).toBe('string');
    expect(r.error.length).toBeGreaterThan(0);
  }
  expect(JSON.stringify(state)).toBe(before);
}

export function clone<T>(x: T): T {
  return JSON.parse(JSON.stringify(x)) as T;
}

export function deepFreeze<T>(o: T): T {
  if (o && typeof o === 'object' && !Object.isFrozen(o)) {
    Object.freeze(o);
    for (const v of Object.values(o as Record<string, unknown>)) deepFreeze(v);
  }
  return o;
}

export function supplyCounts(state: GameState): number[] {
  const c = [0, 0, 0, 0, 0];
  for (const n of state.supply) c[colorOf(n)]++;
  return c;
}

export function clueTiles(state: GameState): number[] {
  return state.players.flatMap((p) => p.clues.map((c) => c.tile));
}

/** R-08: every tile 1..60 is in exactly one place. */
export function tilePartition(state: GameState): number[] {
  return [
    ...state.players[0].stand,
    ...state.players[1].stand,
    ...state.pool,
    ...state.supply,
    ...clueTiles(state),
  ].sort((a, b) => a - b);
}

// ---------------------------------------------------------------------------
// Hand-built fixtures
// ---------------------------------------------------------------------------

/** Two valid stands (one tile per color, ascending) used by many fixtures. */
export const STAND_A = [8, 19, 27, 41, 55]; // colors 2,3,1,0,4
export const STAND_B = [3, 14, 30, 36, 52]; // colors 2,3,4,0,1

export interface Fixture {
  stands?: [number[], number[]];
  pool: number[];
  /** Default: every tile not on a stand or in the pool. */
  supply?: number[];
  current?: PlayerId;
  phase?: Phase;
  turn?: number;
}

/**
 * Build an exact GameState by hand. Tiles not on stands/pool/supply are put in
 * player 0's clue area as correctly answered SORT clues, so the 60-tile
 * partition (R-08) still holds.
 */
export function buildState(f: Fixture): GameState {
  const base = newGame(4242, 0);
  const stands = f.stands ?? [STAND_A, STAND_B];
  const used = new Set<number>([...stands[0], ...stands[1], ...f.pool]);
  const supply = f.supply ?? ALL_NUMBERS.filter((n) => !used.has(n));
  for (const n of supply) used.add(n);
  const leftovers = ALL_NUMBERS.filter((n) => !used.has(n));
  const leftoverClues: Clue[] = leftovers.map((t) => ({
    kind: 'sort',
    tile: t,
    notch: notchOf(stands[0], t),
  }));
  const phase: Phase =
    f.phase ?? (supply.length > 0 ? 'reveal' : f.pool.length > 0 ? 'clue' : 'mustGuess');
  return {
    ...base,
    players: base.players.map((p, i) => ({
      ...p,
      stand: [...stands[i]],
      clues: i === 0 ? leftoverClues : [],
      guessed: false,
      eliminated: false,
    })),
    supply: [...supply],
    pool: [...f.pool],
    current: f.current ?? 0,
    phase,
    turn: f.turn ?? 1,
    winner: null,
    log: [],
  };
}

// ---------------------------------------------------------------------------
// Random play
// ---------------------------------------------------------------------------

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A random legal reveal/clue action for the current player. */
export function randomTurnAction(state: GameState, rand: () => number): Action {
  const player = state.current;
  if (state.phase === 'reveal') {
    const counts = supplyCounts(state);
    const colors = [0, 1, 2, 3, 4].filter((c) => counts[c] > 0) as Color[];
    return { type: 'reveal', player, color: colors[Math.floor(rand() * colors.length)] };
  }
  if (state.phase === 'clue') {
    const tile = state.pool[Math.floor(rand() * state.pool.length)];
    if (rand() < 0.5) return { type: 'sort', player, tile };
    return { type: 'compare', player, tile, slot: Math.floor(rand() * 5) };
  }
  throw new Error(`no turn action in phase ${state.phase}`);
}

/**
 * Play random reveal/clue actions until the game reaches mustGuess/over or
 * `maxActions` actions have been applied. `onStep` sees every transition.
 */
export function playRandom(
  state: GameState,
  rand: () => number,
  maxActions = Infinity,
  onStep?: (prev: GameState, action: Action, next: GameState) => void,
): GameState {
  let s = state;
  for (let i = 0; i < maxActions && (s.phase === 'reveal' || s.phase === 'clue'); i++) {
    const a = randomTurnAction(s, rand);
    const next = act(s, a);
    onStep?.(s, a, next);
    s = next;
  }
  return s;
}
