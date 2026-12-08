import { describe, expect, it } from 'vitest';
import { applyAction, createGame } from '../../src/engine/game';
import { colorOf } from '../../src/engine/tiles';
import { projectView } from '../../src/engine/view';
import type { GameState, PlayerId, PlayerView } from '../../src/engine/types';
import { playAIGame } from './sim';
import { STAND_A, STAND_B, standardState } from './fixtures';

/** Every tile number a view exposes as a tile (not counters like turn numbers). */
function exposedTiles(v: PlayerView): number[] {
  const out = [...v.pool, ...v.myClues.map((c) => c.tile)];
  for (const o of v.opponents) out.push(...o.stand, ...o.clues.map((c) => c.tile));
  for (const e of v.log) {
    if ('tile' in e) out.push(e.tile);
  }
  return out;
}

export function assertHidesOwnStand(state: GameState, p: PlayerId, v: PlayerView): void {
  const own = state.players[p].stand;
  expect(v.finalStands).toBeUndefined();
  expect(v.opponents.map((o) => o.id)).not.toContain(p);
  for (const n of exposedTiles(v)) expect(own).not.toContain(n);
  expect(JSON.stringify(v)).not.toContain(JSON.stringify(own));
  // No supply identities either.
  expect(JSON.stringify(Object.keys(v))).not.toContain('supply"');
}

describe('projectView', () => {
  it('shows the opponent stand, my colors, pool, clues and counts', () => {
    const s = standardState();
    const v0 = projectView(s, 0);
    expect(v0.me).toBe(0);
    expect(v0.myName).toBe('Ann');
    expect(v0.myStandColors).toEqual(STAND_A.map(colorOf));
    expect(v0.opponents).toHaveLength(1);
    expect(v0.opponents[0]).toMatchObject({ id: 1, name: 'Bob', stand: STAND_B, clues: [], guessed: false, eliminated: false });
    expect(v0.pool).toEqual(s.pool);
    expect(v0.supplyCount).toBe(s.supply.length);
    expect(v0.supplyCountByColor.reduce((a, b) => a + b, 0)).toBe(s.supply.length);
    expect(v0.supplyCountByColor).toEqual([0, 1, 2, 3, 4].map((c) => s.supply.filter((n) => colorOf(n) === c).length));
    expect(v0).toMatchObject({ current: 0, phase: 'reveal', turn: 1, winner: null, myGuessed: false, myEliminated: false });
    expect(projectView(s, 1).opponents[0].stand).toEqual(STAND_A);
  });

  it('never reveals my own numbers or the supply before the game ends', () => {
    for (let seed = 0; seed < 10; seed++) {
      playAIGame(seed, ['hard', 'easy'], {
        onStep: ({ after }) => {
          if (after.phase === 'over') return;
          for (const p of [0, 1] as PlayerId[]) assertHidesOwnStand(after, p, projectView(after, p));
        },
      });
    }
  });

  it('exposes finalStands only once the game is over', () => {
    const s0 = standardState();
    const over = applyAction(s0, { type: 'guess', player: 0, numbers: STAND_A });
    if (!over.ok) throw new Error(over.error);
    const v = projectView(over.state, 1);
    expect(v.finalStands).toEqual([STAND_A, STAND_B]);
    expect(v.winner).toBe(0);
    expect(projectView(s0, 1).finalStands).toBeUndefined();
  });

  it('returns copies that do not alias the state', () => {
    const s = createGame({ seed: 4, names: ['A', 'B'] });
    const v = projectView(s, 0);
    v.pool.push(99);
    v.opponents[0].stand.push(99);
    expect(s.pool).toHaveLength(5);
    expect(s.players[1].stand).toHaveLength(5);
  });

  it('throws for an unknown player', () => {
    expect(() => projectView(standardState(), 2 as PlayerId)).toThrow();
  });
});
