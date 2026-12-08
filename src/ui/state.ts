import { STAND_SIZE, type Intent, type SessionStatus, type TableSeat } from '../engine/types';

/** Local, per-game UI state. Never sent over the network. */
export interface UiState {
  /** Pool tile currently selected for a clue. */
  selected: number | null;
  /** Numbers the player crossed out by hand on the deduction board. */
  manual: Set<number>;
  /** Working guess, one note box per slot (raw input text). */
  notes: string[];
  /** True where notes[i] was filled in automatically (row's only remaining option). */
  noteAuto: boolean[];
  guessOpen: boolean;
  guessDraft: string[];
  guessError: string | null;
  toast: string | null;
  connection: SessionStatus;
  /** Latest seats from session.onSeats (names, host flag, connection). */
  seats: TableSeat[];
  /** True if this browser can start games (vs-AI human or online host). */
  isHost: boolean;
  /**
   * One-shot animation flags, set by the controller only for the render that
   * follows the change (so full re-renders don't replay them).
   */
  animate: { newTile: boolean; turnStart: boolean };
}

export function createUiState(): UiState {
  return {
    selected: null,
    manual: new Set(),
    notes: Array(STAND_SIZE).fill(''),
    noteAuto: Array(STAND_SIZE).fill(false),
    guessOpen: false,
    guessDraft: Array(STAND_SIZE).fill(''),
    guessError: null,
    toast: null,
    connection: 'connected',
    seats: [],
    isHost: false,
    animate: { newTile: false, turnStart: false },
  };
}

/** Clear per-game marks when a new game starts on the same session ("Play again"). */
export function resetForNewGame(ui: UiState): void {
  const fresh = createUiState();
  ui.selected = fresh.selected;
  ui.manual = fresh.manual;
  ui.notes = fresh.notes;
  ui.noteAuto = fresh.noteAuto;
  ui.guessOpen = false;
  ui.guessDraft = fresh.guessDraft;
  ui.guessError = null;
}

export interface TableHandlers {
  /** Toggle selection of a pool tile. */
  selectPoolTile(n: number): void;
  /** Submit an intent for my seat. */
  act(intent: Intent): void;
  toggleCross(n: number): void;
  /** Store a typed note box value; it is the player's own from now on (no re-render needed). */
  setNote(index: number, value: string): void;
  openGuess(): void;
  closeGuess(): void;
  setGuessDraft(index: number, value: string): void;
  /** Validate the draft and submit the guess. */
  submitGuess(): void;
  dismissToast(): void;
  playAgain(): void;
  backToLobby(): void;
}

/** Parse the guess draft: 5 distinct integers in 1..60, returned ascending. */
export function parseGuess(draft: string[]): { ok: true; numbers: number[] } | { ok: false; error: string } {
  const numbers: number[] = [];
  for (const raw of draft) {
    const t = raw.trim();
    if (!/^\d{1,2}$/.test(t)) return { ok: false, error: 'Enter five whole numbers from 1 to 60.' };
    const n = Number(t);
    if (n < 1 || n > 60) return { ok: false, error: 'Numbers must be between 1 and 60.' };
    numbers.push(n);
  }
  if (numbers.length !== STAND_SIZE) return { ok: false, error: 'Enter five numbers.' };
  if (new Set(numbers).size !== numbers.length) return { ok: false, error: 'Each number can only appear once.' };
  return { ok: true, numbers: [...numbers].sort((a, b) => a - b) };
}
