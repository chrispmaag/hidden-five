/**
 * Computer opponent. Works only from a PlayerView (never the full GameState).
 *
 * Both levels:
 *  - do nothing once the game is over or after their single guess;
 *  - guess immediately (even on the opponent's turn) once exactly one stand fits;
 *  - in 'mustGuess', guess one of the remaining candidates (all are equally likely).
 * Easy: random reveals/clues, and gambles on a guess on its own turn at <= 3 candidates.
 * Hard: picks the reveal color and the clue that minimise the expected number of
 *       remaining candidates, and only guesses when certain (or forced).
 */
import { COLORS, STAND_SIZE, type AILevel, type Color, type Intent, type PlayerView } from './types';
import { candidateStands, seenNumbers } from './solver';
import { colorOf, dotsOf } from './tiles';
import { pick, randInt } from './rng';

/** Candidate count at or below which easy AI takes a gamble on its own turn. */
export const EASY_GUESS_THRESHOLD = 3;

export function decideAI(view: PlayerView, level: AILevel, rand: () => number): Intent | null {
  if (view.phase === 'over' || view.myGuessed || view.myEliminated) return null;

  const cands = candidateStands(view);
  if (cands.length === 1) return { type: 'guess', numbers: cands[0] };
  if (view.current !== view.me) return null;

  if (view.phase === 'mustGuess') {
    // An empty candidate list would mean the solver is inconsistent; still make a legal guess.
    return { type: 'guess', numbers: cands.length > 0 ? pick(rand, cands) : [1, 2, 3, 4, 5] };
  }
  if (level === 'easy' && cands.length > 0 && cands.length <= EASY_GUESS_THRESHOLD) {
    return { type: 'guess', numbers: pick(rand, cands) };
  }
  // With no candidates (never expected) the scoring below is meaningless; still play legally.
  const smart = level === 'hard' && cands.length > 0;

  if (view.phase === 'reveal') {
    const colors = COLORS.filter((c) => view.supplyCountByColor[c] > 0);
    if (colors.length === 0) return null;
    const color = smart ? bestRevealColor(view, cands, colors, rand) : pick(rand, colors);
    return { type: 'reveal', color };
  }

  if (view.phase === 'clue') {
    if (view.pool.length === 0) return null;
    if (smart) return bestClue(view, cands, rand);
    const tile = pick(rand, view.pool);
    return rand() < 0.5 ? { type: 'sort', tile } : { type: 'compare', tile, slot: randInt(rand, STAND_SIZE) };
  }
  return null;
}

/** Picks uniformly among the options whose score is minimal (within float noise). */
function argmin<T>(options: T[], score: (o: T) => number, rand: () => number): T {
  let best: T[] = [];
  let bestScore = Infinity;
  for (const o of options) {
    const sc = score(o);
    if (sc < bestScore - 1e-9) {
      bestScore = sc;
      best = [o];
    } else if (Math.abs(sc - bestScore) <= 1e-9) {
      best.push(o);
    }
  }
  return pick(rand, best);
}

/** Expected remaining candidates after a clue whose answer splits candidates into these groups. */
function expectedRemaining(groupSizes: Iterable<number>, total: number): number {
  let sum = 0;
  for (const g of groupSizes) sum += g * g;
  return sum / total;
}

/**
 * Revealing color c draws one of the unseen tiles of color c that is NOT mine,
 * uniformly. For a candidate s, the drawn tile t is uniform over U_c \ {s_c}
 * (|U_c| - 1 = supply count of c), and the candidates left are those with
 * slot value != t. Averaging over candidates gives
 *   E = Σ_t (N - m(t))² / (N · supply_c),   m(t) = #candidates using t.
 * Ties fall back to the slot with the most remaining possibilities.
 */
function bestRevealColor(view: PlayerView, cands: number[][], colors: Color[], rand: () => number): Color {
  const n = cands.length;
  const seen = seenNumbers(view);
  const score = (c: Color): number => {
    const slot = view.myStandColors.indexOf(c);
    const uses = new Map<number, number>();
    for (const s of cands) uses.set(s[slot], (uses.get(s[slot]) ?? 0) + 1);
    let sum = 0;
    for (let t = 1; t <= 60; t++) {
      if (colorOf(t) !== c || seen.has(t)) continue;
      const remaining = n - (uses.get(t) ?? 0);
      sum += remaining * remaining;
    }
    const e = sum / (n * view.supplyCountByColor[c]);
    // Secondary key: prefer the slot with more possibilities (scaled to stay below 1 unit).
    return e - uses.size * 1e-6;
  };
  return argmin(colors, score, rand);
}

/** Over every pool tile × {sort, compare slot 0..4}, minimise expected remaining candidates. */
function bestClue(view: PlayerView, cands: number[][], rand: () => number): Intent {
  const options: { intent: Intent; score: number }[] = [];
  const n = cands.length;
  for (const tile of view.pool) {
    const notchCounts = new Map<number, number>();
    for (const s of cands) {
      let notch = 0;
      while (notch < s.length && s[notch] < tile) notch++;
      notchCounts.set(notch, (notchCounts.get(notch) ?? 0) + 1);
    }
    options.push({ intent: { type: 'sort', tile }, score: expectedRemaining(notchCounts.values(), n) });

    const d = dotsOf(tile);
    for (let slot = 0; slot < STAND_SIZE; slot++) {
      let same = 0;
      for (const s of cands) if (dotsOf(s[slot]) === d) same++;
      options.push({ intent: { type: 'compare', tile, slot }, score: expectedRemaining([same, n - same], n) });
    }
  }
  return argmin(options, (o) => o.score, rand).intent;
}
