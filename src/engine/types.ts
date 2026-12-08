/**
 * Hidden Five — shared contract.
 *
 * Every team member codes against this file. Change it only with the
 * coordinator's agreement; additive, backwards-compatible fields are fine.
 * Rule IDs (R-xx) refer to docs/RULES.md.
 */

// ---------------------------------------------------------------------------
// Tiles
// ---------------------------------------------------------------------------

/** 5 colors, indexed 0..4. A tile's color is (n - 1) % 5. */
export type Color = 0 | 1 | 2 | 3 | 4;
export const COLORS: readonly Color[] = [0, 1, 2, 3, 4];
export const COLOR_NAMES: readonly string[] = ['green', 'purple', 'blue', 'red', 'yellow'];

export type Dots = 1 | 2 | 3;

/** A tile is identified by its number n (1..60). */
export interface Tile {
  n: number;
  color: Color;
  /** (k % 3) + 1 where k = floor((n - 1) / 5), i.e. ((n - 1) // 5) % 3 + 1. */
  dots: Dots;
}

export const TILE_COUNT = 60;
export const STAND_SIZE = 5;
/** Notches in a player's sorting zone: before slot 0, between slots, after slot 4. */
export const NOTCH_COUNT = 6;

// ---------------------------------------------------------------------------
// Players and clues
// ---------------------------------------------------------------------------

/** Seats are numbered 0..playerCount-1 in turn (clockwise) order. */
export type PlayerId = 0 | 1 | 2 | 3;
export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 4;
/** Longest allowed player name (after trimming). */
export const MAX_NAME_LENGTH = 20;

/**
 * SORT clue: `notch` = how many of the asker's 5 stand numbers are smaller
 * than `tile` (0..5).
 */
export interface SortClue {
  kind: 'sort';
  tile: number;
  notch: number;
}

/** COMPARE clue: does `tile` have the same number of dots as stand slot `slot`? */
export interface CompareClue {
  kind: 'compare';
  tile: number;
  slot: number;
  same: boolean;
}

export type Clue = SortClue | CompareClue;

export interface PlayerState {
  id: PlayerId;
  name: string;
  /** The 5 hidden numbers, strictly ascending, one of each color. */
  stand: number[];
  /** Clue tiles this player has asked about, in the order asked. */
  clues: Clue[];
  /** True once this player has used their single guess. */
  guessed: boolean;
  /**
   * True if their guess was wrong. An eliminated player's turns are skipped,
   * but their stand and clue tiles stay on the table, visible to everyone.
   */
  eliminated: boolean;
}

// ---------------------------------------------------------------------------
// Game state (authoritative — only the host / engine sees all of it)
// ---------------------------------------------------------------------------

/**
 * reveal    – current player must reveal a tile from the supply (R-turn)
 * clue      – current player must ask a SORT or COMPARE clue
 * mustGuess – supply and pool are both empty: current player must guess
 * over      – game finished; `winner` is set (or null for no winner)
 */
export type Phase = 'reveal' | 'clue' | 'mustGuess' | 'over';

export type LogEntry =
  | { type: 'reveal'; turn: number; player: PlayerId; tile: number }
  | { type: 'skipReveal'; turn: number; player: PlayerId }
  | { type: 'sort'; turn: number; player: PlayerId; tile: number; notch: number }
  | { type: 'compare'; turn: number; player: PlayerId; tile: number; slot: number; same: boolean }
  | { type: 'guess'; turn: number; player: PlayerId; numbers: number[]; correct: boolean }
  | { type: 'end'; turn: number; winner: PlayerId | null };

export interface GameState {
  /** Seed the game was created with. */
  seed: number;
  /** Internal seeded-RNG state, advanced by actions that draw randomly. */
  rng: number;
  players: PlayerState[];
  /** Face-down supply tile numbers. Never shown to any player. */
  supply: number[];
  /** Face-up tiles available to be used for clues. */
  pool: number[];
  current: PlayerId;
  phase: Phase;
  /**
   * 1-based turn counter, incremented whenever the turn passes to the next
   * non-eliminated player (seat order current+1, current+2, … wrapping around).
   */
  turn: number;
  winner: PlayerId | null;
  log: LogEntry[];
}

// ---------------------------------------------------------------------------
// Actions and results
// ---------------------------------------------------------------------------

export type Action =
  | { type: 'reveal'; player: PlayerId; color: Color }
  | { type: 'sort'; player: PlayerId; tile: number }
  | { type: 'compare'; player: PlayerId; tile: number; slot: number }
  /** Allowed at any time, even on another player's turn (R-guess). */
  | { type: 'guess'; player: PlayerId; numbers: number[] };

/** Action without the `player` field — what the UI submits for its own seat. */
export type Intent =
  | { type: 'reveal'; color: Color }
  | { type: 'sort'; tile: number }
  | { type: 'compare'; tile: number; slot: number }
  | { type: 'guess'; numbers: number[] };

export type RuleErrorCode =
  | 'GAME_OVER'
  | 'NOT_YOUR_TURN'
  | 'WRONG_PHASE'
  | 'COLOR_EMPTY'
  | 'TILE_NOT_IN_POOL'
  | 'BAD_SLOT'
  | 'ALREADY_GUESSED'
  | 'BAD_GUESS_FORMAT'
  | 'UNKNOWN_PLAYER';

export type Result =
  | { ok: true; state: GameState }
  | { ok: false; code: RuleErrorCode; error: string };

// ---------------------------------------------------------------------------
// Player view (what one player — human or AI — is allowed to know)
// ---------------------------------------------------------------------------

export interface OpponentView {
  id: PlayerId;
  name: string;
  /** Every other player's stand numbers ARE visible to me (R-visibility). */
  stand: number[];
  clues: Clue[];
  guessed: boolean;
  eliminated: boolean;
}

export interface PlayerView {
  me: PlayerId;
  myName: string;
  /** Colors of my own 5 stand slots, in ascending-number order. Numbers are hidden. */
  myStandColors: Color[];
  myClues: Clue[];
  myGuessed: boolean;
  myEliminated: boolean;
  /** 2..4. Seats are 0..playerCount-1. */
  playerCount: number;
  /** Every other player, ordered by seat id. */
  opponents: OpponentView[];
  pool: number[];
  /** How many face-down tiles of each color remain (index = Color). */
  supplyCountByColor: number[];
  supplyCount: number;
  current: PlayerId;
  phase: Phase;
  turn: number;
  winner: PlayerId | null;
  log: LogEntry[];
  /** Only present once phase === 'over': every player's stand, indexed by PlayerId. */
  finalStands?: number[][];
}

// ---------------------------------------------------------------------------
// Engine API (implemented in src/engine/*)
// ---------------------------------------------------------------------------

export interface CreateGameOptions {
  seed: number;
  /** One name per seat, 2..4 entries (MIN_PLAYERS..MAX_PLAYERS). createGame throws otherwise. */
  names: string[];
  /** Defaults to a seeded-random starting player. */
  startingPlayer?: PlayerId;
}

/*
 * src/engine/tiles.ts  : tileInfo(n): Tile; ALL_TILES: Tile[]; colorOf(n); dotsOf(n)
 * src/engine/game.ts   : createGame(opts: CreateGameOptions): GameState
 *                        applyAction(state: GameState, action: Action): Result   (pure)
 * src/engine/view.ts   : projectView(state: GameState, player: PlayerId): PlayerView
 * src/engine/solver.ts : candidateStands(view: PlayerView): number[][]
 *                        possibleBySlot(view: PlayerView): number[][]
 * src/engine/ai.ts     : decideAI(view: PlayerView, level: AILevel, rand: () => number): Intent | null
 *                        (null = nothing to do right now)
 */
export type AILevel = 'easy' | 'hard';

// ---------------------------------------------------------------------------
// Session API (implemented in src/net/session.ts) — what the UI talks to
// ---------------------------------------------------------------------------

/**
 * waiting      – at the table, game not started yet (online: waiting room)
 * connected    – game in progress or finished; views are flowing
 * disconnected – a guest lost the host. (When a guest drops, the host stays 'connected'
 *                and that seat shows connected:false; the same name may rejoin.)
 */
export type SessionStatus = 'waiting' | 'connected' | 'disconnected';

/** A seat at an online table before/while playing. Seat 0 is always the host. */
export interface TableSeat {
  id: PlayerId;
  name: string;
  isHost: boolean;
  isAI: boolean;
  connected: boolean;
}

export type StartResult = { ok: true } | { ok: false; error: string };

export interface GameSession {
  readonly me: PlayerId;
  /** Called immediately with the current view (if any) and on every change. Returns unsubscribe. */
  subscribe(cb: (view: PlayerView) => void): () => void;
  onStatus(cb: (status: SessionStatus) => void): () => void;
  act(intent: Intent): Promise<{ ok: true } | { ok: false; code: RuleErrorCode | 'NETWORK'; error: string }>;
  /** Called immediately with the current seats and on every change (joins, leaves, renames). */
  onSeats(cb: (seats: TableSeat[]) => void): () => void;
  /**
   * Host-side only (vs-AI and online host). Starts a game with the seated players
   * (needs MIN_PLAYERS..MAX_PLAYERS seats), or — once the current game is over —
   * starts a fresh game with the same seats ("Play again"). Guests receive the new
   * views automatically. Not allowed while a game is in progress.
   */
  start?(): StartResult;
  dispose(): void;
  /** Host-side only (vs-AI and online host): full authoritative state, for ?debug=1 tests. */
  debugState?(): GameState | null;
}

export type TransportKind = 'peer' | 'broadcast';

/*
 * src/net/session.ts:
 *   startVsAI(opts: { level: AILevel; seed?: number; name?: string; aiDelayMs?: number }): GameSession
 *     – human = seat 0, one AI = seat 1; the game starts immediately. start() = play again.
 *   hostOnline(opts: { name: string; seed?: number; kind: TransportKind; code?: string })
 *     : Promise<{ code: string; session: GameSession }>
 *     – host = seat 0. Status 'waiting' while guests join (up to MAX_PLAYERS seats in total);
 *       the host calls session.start() once at least one guest is seated.
 *   joinOnline(opts: { code: string; name: string; kind: TransportKind }): Promise<GameSession>
 *     – resolves once the host has given this guest a seat (1..3); rejects if the table
 *       is full or the game has already started. Status 'waiting' until the host starts.
 *   Names are trimmed and capped at MAX_NAME_LENGTH; the host makes duplicates unique
 *   ("Sam", "Sam (2)"). An empty name becomes "Player <seat+1>".
 */
