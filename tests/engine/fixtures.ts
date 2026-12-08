/** Hand-built game states for targeted rule tests. */
import { createGame } from '../../src/engine/game';
import { tilesOfColor } from '../../src/engine/tiles';
import { COLORS, type GameState, type PlayerId } from '../../src/engine/types';

export interface Layout {
  stands: [number[], number[]];
  pool: number[];
  /** Defaults to every tile not in a stand or the pool. */
  supply?: number[];
  current?: PlayerId;
  phase?: GameState['phase'];
}

export function makeState(layout: Layout): GameState {
  const base = createGame({ seed: 1, names: ['Ann', 'Bob'], startingPlayer: layout.current ?? 0 });
  const used = new Set([...layout.stands[0], ...layout.stands[1], ...layout.pool]);
  const supply =
    layout.supply ??
    COLORS.flatMap((c) => tilesOfColor(c))
      .filter((n) => !used.has(n))
      .sort((a, b) => a - b);
  return {
    ...base,
    players: base.players.map((p, i) => ({ ...p, stand: [...layout.stands[i]] })),
    pool: [...layout.pool],
    supply,
    current: layout.current ?? 0,
    phase: layout.phase ?? 'reveal',
  };
}

/** A fixed, easy-to-reason-about layout. Player 0: 1,7,13,19,25. Player 1: 26,32,38,44,50. */
export const STAND_A = [1, 7, 13, 19, 25];
export const STAND_B = [26, 32, 38, 44, 50];
export const POOL = [51, 52, 53, 54, 55];

export function standardState(overrides: Partial<Layout> = {}): GameState {
  return makeState({ stands: [STAND_A, STAND_B], pool: POOL, ...overrides });
}
