/** Shared test helpers: drive complete AI-vs-AI games through the pure engine. */
import { applyAction, createGame, intentToAction, otherPlayer } from '../../src/engine/game';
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
 * Plays one game with AI levels per seat. Each step the off-turn player is
 * consulted first (it may only guess), then the current player.
 * Throws if an AI produces an illegal intent or the game stalls.
 */
export function playAIGame(seed: number, levels: [AILevel, AILevel], opts: SimOptions = {}): GameState {
  let state = createGame({ seed, names: ['A', 'B'], startingPlayer: opts.startingPlayer });
  const rands = [makeRng(seed * 7 + 1), makeRng(seed * 13 + 2)];
  const maxSteps = opts.maxSteps ?? 500;
  for (let step = 0; step < maxSteps && state.phase !== 'over'; step++) {
    let acted = false;
    for (const p of [otherPlayer(state.current), state.current]) {
      const intent = decideAI(projectView(state, p), levels[p], rands[p]);
      if (!intent) continue;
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
