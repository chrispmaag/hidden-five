import { describe, expect, it } from 'vitest';
import { decideAI } from '../../src/engine/ai';
import { applyAction, createGame, intentToAction } from '../../src/engine/game';
import { candidateStands } from '../../src/engine/solver';
import { projectView } from '../../src/engine/view';
import { makeRng } from '../../src/engine/rng';
import type { AILevel, GameState, PlayerView } from '../../src/engine/types';
import { playAIGame } from './sim';
import { STAND_A, STAND_B, makeState, standardState } from './fixtures';

const LEVELS: AILevel[] = ['easy', 'hard'];

/** A view where the solver leaves exactly one candidate for player 0. */
function solvedView(current: 0 | 1): { state: GameState; view: PlayerView } {
  // Put every other tile of player 0's colors in plain sight via the pool.
  const others = Array.from({ length: 60 }, (_, i) => i + 1).filter((n) => !STAND_A.includes(n) && !STAND_B.includes(n));
  const state = makeState({ stands: [STAND_A, STAND_B], pool: others, supply: [], current, phase: 'clue' });
  return { state, view: projectView(state, 0) };
}

describe('decideAI', () => {
  it('does nothing once the game is over or after guessing', () => {
    const r = applyAction(standardState(), { type: 'guess', player: 1, numbers: STAND_B });
    if (!r.ok) throw new Error(r.error);
    for (const level of LEVELS) expect(decideAI(projectView(r.state, 0), level, makeRng(1))).toBeNull();
    const guessed = standardState();
    guessed.players[0].guessed = true;
    for (const level of LEVELS) expect(decideAI(projectView(guessed, 0), level, makeRng(1))).toBeNull();
  });

  it('guesses as soon as one candidate remains, even off-turn', () => {
    for (const current of [0, 1] as const) {
      const { view } = solvedView(current);
      expect(candidateStands(view)).toEqual([STAND_A]);
      for (const level of LEVELS) expect(decideAI(view, level, makeRng(2))).toEqual({ type: 'guess', numbers: STAND_A });
    }
  });

  it('waits off-turn while several candidates remain', () => {
    const s = standardState({ current: 1 });
    for (const level of LEVELS) expect(decideAI(projectView(s, 0), level, makeRng(3))).toBeNull();
  });

  it('guesses in mustGuess', () => {
    const s = makeState({ stands: [STAND_A, STAND_B], pool: [], supply: [], phase: 'mustGuess' });
    for (const level of LEVELS) {
      const intent = decideAI(projectView(s, 0), level, makeRng(4));
      expect(intent?.type).toBe('guess');
      expect(applyAction(s, intentToAction(intent!, 0)).ok).toBe(true);
    }
  });

  it('easy gambles at <= 3 candidates on its own turn; hard does not', () => {
    // Remove all but 2 options for slot 0 (color 0) and fix the other slots.
    const keep = new Set([1, 6, 7, 13, 19, 25, ...STAND_B]);
    const pool = Array.from({ length: 60 }, (_, i) => i + 1).filter((n) => !keep.has(n));
    const s = makeState({ stands: [STAND_A, STAND_B], pool, supply: [6], phase: 'reveal' });
    const v = projectView(s, 0);
    expect(candidateStands(v)).toHaveLength(2);
    expect(decideAI(v, 'easy', makeRng(5))?.type).toBe('guess');
    expect(decideAI(v, 'hard', makeRng(5))).toEqual({ type: 'reveal', color: 0 });
  });

  it('hard picks an informative clue', () => {
    // Tile 52 (1 dot) compared with a slot splits candidates; a sort above every stand number would not.
    const s = standardState({ phase: 'clue' });
    const intent = decideAI(projectView(s, 0), 'hard', makeRng(6));
    expect(intent).not.toBeNull();
    expect(['sort', 'compare']).toContain(intent!.type);
    expect(applyAction(s, intentToAction(intent!, 0)).ok).toBe(true);
  });

  it('only ever proposes legal intents (both levels, many seeds)', () => {
    for (let seed = 0; seed < 20; seed++) {
      for (const levels of [['easy', 'easy'], ['hard', 'hard'], ['easy', 'hard']] as [AILevel, AILevel][]) {
        // playAIGame applies every intent and throws if the engine rejects one.
        expect(() => playAIGame(seed, levels)).not.toThrow();
      }
    }
  });

  it('never mutates its view and always moves on its own turn while the game runs', () => {
    for (let seed = 0; seed < 10; seed++) {
      for (const level of LEVELS) {
        playAIGame(seed, [level, level], {
          onStep: ({ after }) => {
            if (after.phase === 'over') return;
            const v = projectView(after, after.current);
            const snapshot = JSON.stringify(v);
            expect(decideAI(v, level, makeRng(seed))).not.toBeNull();
            expect(JSON.stringify(v)).toBe(snapshot);
          },
        });
      }
    }
  });

  it('is deterministic given the same view and rand seed', () => {
    const s = createGame({ seed: 8, names: ['A', 'B'], startingPlayer: 0 });
    for (const level of LEVELS) {
      expect(decideAI(projectView(s, 0), level, makeRng(9))).toEqual(decideAI(projectView(s, 0), level, makeRng(9)));
    }
  });
});

describe('AI vs AI simulation', () => {
  const SEEDS = Array.from({ length: 50 }, (_, i) => i + 1);

  for (const levels of [['easy', 'easy'], ['hard', 'hard']] as [AILevel, AILevel][]) {
    it(`${levels.join(' vs ')}: every game ends with a winner`, () => {
      for (const seed of SEEDS) {
        const end = playAIGame(seed, levels);
        expect(end.phase).toBe('over');
        expect(end.winner).not.toBeNull();
      }
    });
  }

  it('hard beats easy more often than not (seats alternated)', () => {
    let hardWins = 0;
    let games = 0;
    for (const seed of SEEDS) {
      for (const hardSeat of [0, 1] as const) {
        const levels: [AILevel, AILevel] = hardSeat === 0 ? ['hard', 'easy'] : ['easy', 'hard'];
        const end = playAIGame(seed, levels);
        expect(end.phase).toBe('over');
        expect(end.winner).not.toBeNull();
        games++;
        if (end.winner === hardSeat) hardWins++;
      }
    }
    console.info(`hard won ${hardWins}/${games} vs easy`);
    expect(hardWins / games).toBeGreaterThan(0.5);
  });
});
