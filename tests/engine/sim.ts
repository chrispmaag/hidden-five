/** Shared test helpers: drive complete AI-vs-AI games through the pure engine. */
import { applyAction, createGame, intentToAction } from '../../src/engine/game';
import { projectView } from '../../src/engine/view';
import { decideAI } from '../../src/engine/ai';
import { makeRng } from '../../src/engine/rng';
import type { AILevel, GameState, Intent, PlayerId } from '../../src/engine/types';

export interface SimStep {
  player: PlayerId;
  intent: Intent;
  before: GameState;
  after: GameState;
}

export interface SimOptions {
  /** Called after every applied action (e.g. to assert invariants). */
  onStep?: (step: SimStep) => void;
  maxSteps?: number;
  startingPlayer?: PlayerId;
}

/**
 * Plays one game with one AI level per seat (2..4 seats). Each step the
 * off-turn players are consulted first, in seat order after the current
 * player (they may only guess), then the current player.
 * Throws if an AI produces an illegal intent, an off-turn non-guess, or the game stalls.
 */
export function playAIGame(seed: number, levels: AILevel[], opts: SimOptions = {}): GameState {
  const names = levels.map((_, i) => `P${i}`);
  let state = createGame({ seed, names, startingPlayer: opts.startingPlayer });
  const rands = levels.map((_, i) => makeRng(seed * 7 + i * 13 + 1));
  const n = levels.length;
  const maxSteps = opts.maxSteps ?? 1000;
  for (let step = 0; step < maxSteps && state.phase !== 'over'; step++) {
    let acted = false;
    const order = Array.from({ length: n }, (_, i) => ((state.current + 1 + i) % n) as PlayerId);
    for (const p of order) {
      const intent = decideAI(projectView(state, p), levels[p], rands[p]);
      if (!intent) continue;
      if (p !== state.current && intent.type !== 'guess') throw new Error(`Off-turn non-guess by P${p} (seed ${seed})`);
      const res = applyAction(state, intentToAction(intent, p));
      if (!res.ok) throw new Error(`Illegal AI intent ${JSON.stringify(intent)} by P${p}: ${res.code} (seed ${seed})`);
      opts.onStep?.({ player: p, intent, before: state, after: res.state });
      state = res.state;
      acted = true;
      break;
    }
    if (!acted) throw new Error(`Game stalled at turn ${state.turn} phase ${state.phase} (seed ${seed})`);
  }
  return state;
}
