/**
 * Core rules engine: createGame + applyAction.
 *
 * applyAction is pure: it never mutates its input. It clones the state,
 * applies the action to the clone, and returns the clone. All randomness
 * comes from the mulberry32 state stored in `state.rng`.
 *
 * 2..4 players. Turns go seat+1 (wrapping), skipping eliminated players.
 * A wrong guess eliminates the guesser; the game ends when one player is
 * left (or on a correct guess). If the current player is eliminated, the
 * turn passes at once and the next player's phase is computed fresh.
 *
 * Error precedence (first matching check wins):
 *   GAME_OVER → UNKNOWN_PLAYER →
 *   guess:  ALREADY_GUESSED → BAD_GUESS_FORMAT
 *   others: NOT_YOUR_TURN → WRONG_PHASE → COLOR_EMPTY | TILE_NOT_IN_POOL → BAD_SLOT
 */
import {
  COLORS,
  MAX_PLAYERS,
  MIN_PLAYERS,
  STAND_SIZE,
  type Action,
  type Color,
  type CreateGameOptions,
  type GameState,
  type Intent,
  type LogEntry,
  type Phase,
  type PlayerId,
  type PlayerState,
  type PlayerView,
  type Result,
  type RuleErrorCode,
} from './types';
import { colorOf, dotsOf, isColor, isTileNumber, tilesOfColor } from './tiles';
import { nextRandom, seedToState } from './rng';

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

/** A seat id that exists in this game (0..players.length-1). */
export function isSeat(state: GameState, p: unknown): p is PlayerId {
  return typeof p === 'number' && Number.isInteger(p) && p >= 0 && p < state.players.length;
}

/**
 * The next non-eliminated seat after `from` in seat order (wrapping).
 * Returns `from` itself if nobody else is left.
 */
export function nextActivePlayer(state: GameState, from: PlayerId): PlayerId {
  const n = state.players.length;
  for (let step = 1; step <= n; step++) {
    const p = ((from + step) % n) as PlayerId;
    if (!state.players[p].eliminated) return p;
  }
  return from;
}

/** Deep copy of a game state (all fields are plain data). */
export function cloneState(s: GameState): GameState {
  return {
    seed: s.seed,
    rng: s.rng,
    players: s.players.map(clonePlayer),
    supply: [...s.supply],
    pool: [...s.pool],
    current: s.current,
    phase: s.phase,
    turn: s.turn,
    winner: s.winner,
    log: s.log.map((e) => (e.type === 'guess' ? { ...e, numbers: [...e.numbers] } : { ...e })),
  };
}

function clonePlayer(p: PlayerState): PlayerState {
  return { ...p, stand: [...p.stand], clues: p.clues.map((c) => ({ ...c })) };
}

/** A guess must be exactly 5 integers in 1..60, strictly ascending. */
export function isValidGuessFormat(numbers: unknown): numbers is number[] {
  if (!Array.isArray(numbers) || numbers.length !== STAND_SIZE) return false;
  for (let i = 0; i < numbers.length; i++) {
    if (!isTileNumber(numbers[i])) return false;
    if (i > 0 && numbers[i] <= numbers[i - 1]) return false;
  }
  return true;
}

/**
 * Phase for the player who has just received the turn:
 * supply left → reveal; only pool left → clue (reveal skipped); nothing left → mustGuess.
 */
export function nextPhase(supplyCount: number, poolCount: number): Phase {
  if (supplyCount > 0) return 'reveal';
  if (poolCount > 0) return 'clue';
  return 'mustGuess';
}

/** Attaches a player id to a UI intent. */
export function intentToAction(intent: Intent, player: PlayerId): Action {
  switch (intent.type) {
    case 'reveal':
      return { type: 'reveal', player, color: intent.color };
    case 'sort':
      return { type: 'sort', player, tile: intent.tile };
    case 'compare':
      return { type: 'compare', player, tile: intent.tile, slot: intent.slot };
    case 'guess':
      return { type: 'guess', player, numbers: Array.isArray(intent.numbers) ? [...intent.numbers] : intent.numbers };
  }
}

/**
 * Every non-guess intent the viewing player may submit right now
 * (empty when it is not their turn). Guesses are always allowed for a player
 * who has not guessed and are not enumerated here.
 */
export function legalIntents(view: PlayerView): Intent[] {
  if (view.phase === 'over' || view.current !== view.me) return [];
  if (view.phase === 'reveal') {
    return COLORS.filter((c) => view.supplyCountByColor[c] > 0).map((color) => ({ type: 'reveal', color }));
  }
  if (view.phase === 'clue') {
    const out: Intent[] = [];
    for (const tile of view.pool) {
      out.push({ type: 'sort', tile });
      for (let slot = 0; slot < STAND_SIZE; slot++) out.push({ type: 'compare', tile, slot });
    }
    return out;
  }
  return [];
}

// ---------------------------------------------------------------------------
// createGame
// ---------------------------------------------------------------------------

export function createGame(opts: CreateGameOptions): GameState {
  const names = opts.names;
  if (!Array.isArray(names) || names.length < MIN_PLAYERS || names.length > MAX_PLAYERS) {
    throw new RangeError(`A game needs ${MIN_PLAYERS}..${MAX_PLAYERS} player names.`);
  }
  const count = names.length;
  if (opts.startingPlayer !== undefined && !(Number.isInteger(opts.startingPlayer) && opts.startingPlayer >= 0 && opts.startingPlayer < count)) {
    throw new RangeError(`startingPlayer must be a seat 0..${count - 1}.`);
  }
  let rng = seedToState(opts.seed);
  const rand = (): number => {
    const [v, s] = nextRandom(rng);
    rng = s;
    return v;
  };
  // Remaining tiles of each color, ascending.
  const byColor: number[][] = COLORS.map((c) => tilesOfColor(c));
  const take = (c: Color): number => {
    const list = byColor[c];
    const i = Math.min(list.length - 1, Math.floor(rand() * list.length));
    return list.splice(i, 1)[0];
  };

  const players: PlayerState[] = names.map((name, id) => ({
    id: id as PlayerId,
    name: String(name),
    stand: COLORS.map(take).sort((a, b) => a - b),
    clues: [],
    guessed: false,
    eliminated: false,
  }));
  const pool = COLORS.map(take);
  const supply = byColor.flat().sort((a, b) => a - b);
  // Supply = 60 - 5·N - 5 (45 / 40 / 35 for 2 / 3 / 4 players).
  const current = (opts.startingPlayer ?? Math.min(count - 1, Math.floor(rand() * count))) as PlayerId;

  return {
    seed: opts.seed,
    rng,
    players,
    supply,
    pool,
    current,
    phase: 'reveal',
    turn: 1,
    winner: null,
    log: [],
  };
}

// ---------------------------------------------------------------------------
// applyAction
// ---------------------------------------------------------------------------

function fail(code: RuleErrorCode, error: string): Result {
  return { ok: false, code, error };
}

export function applyAction(state: GameState, action: Action): Result {
  if (state.phase === 'over') return fail('GAME_OVER', 'The game is over.');
  if (!action || typeof action !== 'object') return fail('WRONG_PHASE', 'Malformed action.');
  const p = action.player;
  if (!isSeat(state, p)) return fail('UNKNOWN_PLAYER', `Unknown player: ${String(p)}`);

  if (action.type === 'guess') return applyGuess(state, p, action.numbers);

  if (p !== state.current) return fail('NOT_YOUR_TURN', "It is not your turn.");

  switch (action.type) {
    case 'reveal':
      return applyReveal(state, p, action.color);
    case 'sort':
      return applyClue(state, p, action.tile, null);
    case 'compare':
      return applyClue(state, p, action.tile, action.slot);
    default:
      // Runtime guard for untyped input (e.g. from the network).
      return fail('WRONG_PHASE', `Unknown action type: ${String((action as { type?: unknown }).type)}`);
  }
}

function applyReveal(state: GameState, p: PlayerId, color: Color): Result {
  if (state.phase !== 'reveal') return fail('WRONG_PHASE', `Cannot reveal during phase '${state.phase}'.`);
  const ofColor = isColor(color) ? state.supply.filter((n) => colorOf(n) === color) : [];
  if (ofColor.length === 0) return fail('COLOR_EMPTY', `No face-down tiles of color ${String(color)} remain.`);

  const s = cloneState(state);
  const [v, next] = nextRandom(s.rng);
  s.rng = next;
  const tile = ofColor[Math.min(ofColor.length - 1, Math.floor(v * ofColor.length))];
  s.supply = s.supply.filter((n) => n !== tile);
  s.pool.push(tile);
  s.log.push({ type: 'reveal', turn: s.turn, player: p, tile });
  s.phase = 'clue';
  return { ok: true, state: s };
}

/** SORT when slot === null, otherwise COMPARE against that slot. */
function applyClue(state: GameState, p: PlayerId, tile: number, slot: number | null): Result {
  if (state.phase !== 'clue') return fail('WRONG_PHASE', `Cannot ask a clue during phase '${state.phase}'.`);
  if (!state.pool.includes(tile)) return fail('TILE_NOT_IN_POOL', `Tile ${String(tile)} is not in the pool.`);
  if (slot !== null && !(Number.isInteger(slot) && slot >= 0 && slot < STAND_SIZE)) {
    return fail('BAD_SLOT', `Slot must be 0..${STAND_SIZE - 1}.`);
  }

  const s = cloneState(state);
  const asker = s.players[p];
  s.pool = s.pool.filter((n) => n !== tile);
  let entry: LogEntry;
  if (slot === null) {
    const notch = asker.stand.filter((n) => n < tile).length;
    asker.clues.push({ kind: 'sort', tile, notch });
    entry = { type: 'sort', turn: s.turn, player: p, tile, notch };
  } else {
    const same = dotsOf(tile) === dotsOf(asker.stand[slot]);
    asker.clues.push({ kind: 'compare', tile, slot, same });
    entry = { type: 'compare', turn: s.turn, player: p, tile, slot, same };
  }
  s.log.push(entry);
  passTurn(s);
  return { ok: true, state: s };
}

/** Hands the turn to the next non-eliminated player and works out their starting phase. Mutates `s`. */
function passTurn(s: GameState): void {
  s.current = nextActivePlayer(s, s.current);
  s.turn += 1;
  s.phase = nextPhase(s.supply.length, s.pool.length);
  if (s.phase === 'clue') s.log.push({ type: 'skipReveal', turn: s.turn, player: s.current });
}

function applyGuess(state: GameState, p: PlayerId, numbers: unknown): Result {
  // Eliminated players have used their guess, so they get ALREADY_GUESSED too.
  if (state.players[p].guessed) return fail('ALREADY_GUESSED', 'You have already used your guess.');
  if (!isValidGuessFormat(numbers)) {
    return fail('BAD_GUESS_FORMAT', 'A guess must be 5 different numbers from 1 to 60 in ascending order.');
  }

  const s = cloneState(state);
  const me = s.players[p];
  const correct = numbers.every((n, i) => n === me.stand[i]);
  me.guessed = true;
  s.log.push({ type: 'guess', turn: s.turn, player: p, numbers: [...numbers], correct });

  if (correct) {
    endGame(s, p);
  } else {
    me.eliminated = true;
    const alive = s.players.filter((pl) => !pl.eliminated);
    if (alive.length <= 1) {
      // Last player standing wins (always the case with two players).
      endGame(s, alive.length === 1 ? alive[0].id : null);
    } else if (s.current === p) {
      // Eliminated mid-turn (or in mustGuess): the turn moves on immediately.
      // A tile revealed earlier this turn simply stays in the pool.
      passTurn(s);
    }
  }
  return { ok: true, state: s };
}

function endGame(s: GameState, winner: PlayerId | null): void {
  s.winner = winner;
  s.phase = 'over';
  s.log.push({ type: 'end', turn: s.turn, winner });
}
