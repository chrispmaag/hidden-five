import { STAND_SIZE, type Intent, type SessionStatus } from '../engine/types';

/** Local, per-game UI state. Never sent over the network. */
export interface UiState {
  /** Pool tile currently selected for a clue. */
  selected: number | null;
  /** Numbers the player crossed out by hand on the deduction board. */
  manual: Set<number>;
  /** Working guess, one note box per slot (raw input text). */
  notes: string[];
  guessOpen: boolean;
  guessDraft: string[];
  guessError: string | null;
  toast: string | null;
  connection: SessionStatus;
}

export function createUiState(): UiState {
  return {
    selected: null,
    manual: new Set(),
    notes: Array(STAND_SIZE).fill(''),
    guessOpen: false,
    guessDraft: Array(STAND_SIZE).fill(''),
    guessError: null,
    toast: null,
    connection: 'connected',
  };
}

export interface TableHandlers {
  /** Toggle selection of a pool tile. */
  selectPoolTile(n: number): void;
  /** Submit an intent for my seat. */
  act(intent: Intent): void;
  toggleCross(n: number): void;
  /** Store a note box value (no re-render needed). */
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
