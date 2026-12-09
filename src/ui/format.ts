import type { LogEntry, OpponentView, PlayerId, PlayerView, TableSeat } from '../engine/types';

/** Plain-text helpers for status, log and outcome. All output is set via textContent. */

export const STATUS = {
  reveal: 'Reveal a tile: pick a color',
  clue: 'Ask a clue: pick a tile from the pool, then Sort or Compare with one of your slots',
  mustGuess: 'Supply and pool are empty: you must guess',
  eliminated: "You're out — watching the rest of the game",
} as const;

export function isMyTurn(view: PlayerView): boolean {
  return view.phase !== 'over' && view.current === view.me;
}

export function canGuess(view: PlayerView): boolean {
  return !view.myGuessed && !view.myEliminated && view.phase !== 'over';
}

/**
 * The tile most recently added to the pool: the tile of the latest 'reveal'
 * log entry, if it is still in the pool. Null before any reveal or once used.
 */
export function newestPoolTile(view: PlayerView): number | null {
  for (let i = view.log.length - 1; i >= 0; i--) {
    const e = view.log[i];
    if (e.type === 'reveal') return view.pool.includes(e.tile) ? e.tile : null;
  }
  return null;
}

export const DOC_TITLE = 'Hidden Five';
export const DOC_TITLE_MY_TURN = '\u25cf Your turn \u2014 Hidden Five';

/** Display name for any seat in the view. */
export function playerName(view: PlayerView, id: PlayerId | number): string {
  if (id === view.me) return view.myName || `Player ${id + 1}`;
  return view.opponents.find((o) => o.id === id)?.name || `Player ${id + 1}`;
}

/** Opponents in turn order, starting with the seat after mine. */
export function opponentsInTurnOrder(view: PlayerView): OpponentView[] {
  const count = Math.max(view.playerCount || 0, view.opponents.length + 1);
  const dist = (id: number) => (id - view.me + count) % count;
  return [...view.opponents].sort((a, b) => dist(a.id) - dist(b.id));
}

/** Host's display name: from seats if known, else seat 0. */
export function hostName(view: PlayerView | null, seats: TableSeat[]): string {
  const seat = seats.find((s) => s.isHost);
  if (seat) return seat.name;
  return view ? playerName(view, 0) : 'the host';
}

export function outcomeText(view: PlayerView): string {
  if (view.winner === view.me) return 'You win!';
  if (view.winner === null) return 'You lose — nobody found their five';
  if (view.log.some((e) => e.type === 'guess' && e.player === view.me && !e.correct)) return 'You lose — your guess was wrong';
  const winnerGuessedRight = view.log.some((e) => e.type === 'guess' && e.player === view.winner && e.correct);
  return winnerGuessedRight
    ? `You lose — ${playerName(view, view.winner)} found their five`
    : `You lose — ${playerName(view, view.winner)} is the last player standing`;
}

/** One guess made during the game, checked against the guesser's real stand. */
export interface GuessResult {
  player: PlayerId;
  correct: boolean;
  /** The 5 guessed numbers, ascending (slot order). */
  guessed: number[];
  /** The guesser's real stand, ascending; empty if not known to this view. */
  actual: number[];
  /** Slot indexes (0..4) where the guess differs from the real number. */
  wrongSlots: number[];
}

/**
 * Every guess in the log, in order, compared slot by slot with the real
 * stand. Real stands come from view.finalStands, so this is only complete
 * once the game is over.
 */
export function guessResults(view: PlayerView): GuessResult[] {
  const out: GuessResult[] = [];
  for (const e of view.log) {
    if (e.type !== 'guess') continue;
    const actual = view.finalStands?.[e.player] ? [...view.finalStands[e.player]] : [];
    const wrongSlots = actual.length ? e.numbers.map((n, i) => (n === actual[i] ? -1 : i)).filter((i) => i >= 0) : [];
    out.push({ player: e.player, correct: e.correct, guessed: [...e.numbers], actual, wrongSlots });
  }
  return out;
}

/** Headline for one guess on the end screen. */
export function guessResultText(r: GuessResult, view: PlayerView): string {
  const mine = r.player === view.me;
  const who = mine ? 'You' : playerName(view, r.player);
  if (r.correct) {
    return mine
      ? 'Congratulations — you guessed all five numbers correctly!'
      : `${who} guessed all five numbers correctly.`;
  }
  const k = r.wrongSlots.length;
  const count = k ? `${k} of 5 numbers ${k === 1 ? 'was' : 'were'} wrong` : 'the guess was wrong';
  return `${who} guessed wrong and ${mine ? 'were' : 'was'} eliminated: ${count}.`;
}

/** One line per wrong slot, e.g. "Slot 2: guessed 14, actually 19". */
export function wrongSlotLines(r: GuessResult): string[] {
  return r.wrongSlots.map((i) => `Slot ${i + 1}: guessed ${r.guessed[i]}, actually ${r.actual[i]}`);
}

/** The phase instruction shown in the status bar. */
export function instructionText(view: PlayerView): string {
  if (view.phase === 'over') return view.winner === view.me ? 'You win!' : 'You lose';
  if (!isMyTurn(view)) return `${playerName(view, view.current)}'s turn…`;
  if (view.phase === 'reveal') return STATUS.reveal;
  if (view.phase === 'clue') return STATUS.clue;
  return STATUS.mustGuess;
}

export function turnText(view: PlayerView): string {
  if (view.phase === 'over') return 'Game over';
  return isMyTurn(view) ? 'Your turn' : '';
}

function actor(player: PlayerId, view: PlayerView): string {
  return player === view.me ? 'You' : playerName(view, player);
}

/** One readable sentence per log entry. Slots are shown 1-based, notches 0..5. */
export function logSentence(entry: LogEntry, view: PlayerView): string {
  switch (entry.type) {
    case 'reveal':
      return `${actor(entry.player, view)} revealed ${entry.tile}`;
    case 'skipReveal':
      return `${actor(entry.player, view)} skipped the reveal (supply empty)`;
    case 'sort':
      return `${actor(entry.player, view)} sorted ${entry.tile} into notch ${entry.notch}`;
    case 'compare':
      return `${actor(entry.player, view)} compared ${entry.tile} with slot ${entry.slot + 1}: ${
        entry.same ? 'same dots' : 'different dots'
      }`;
    case 'guess': {
      const who = actor(entry.player, view);
      const head = `${who} guessed ${entry.numbers.join(', ')}`;
      if (entry.correct) return `${head}: correct!`;
      return `${head}: wrong — ${entry.player === view.me ? "you're" : `${who} is`} out`;
    }
    case 'end':
      if (entry.winner === null) return 'Game over: no winner';
      return entry.winner === view.me ? 'Game over: you win' : `Game over: ${playerName(view, entry.winner)} wins`;
  }
}
