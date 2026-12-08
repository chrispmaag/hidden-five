import type { LogEntry, PlayerId, PlayerView } from '../engine/types';

/** Plain-text helpers for status, log and outcome. All output is set via textContent. */

export const STATUS = {
  reveal: 'Reveal a tile: pick a color',
  clue: 'Ask a clue: pick a tile from the pool, then Sort or Compare with one of your slots',
  mustGuess: 'Supply and pool are empty: you must guess',
  opponent: 'Opponent’s turn…',
} as const;

export function isMyTurn(view: PlayerView): boolean {
  return view.phase !== 'over' && view.current === view.me;
}

export function canGuess(view: PlayerView): boolean {
  return !view.myGuessed && view.phase !== 'over';
}

export function outcomeText(view: PlayerView): string {
  return view.winner === view.me ? 'You win!' : 'You lose';
}

export function outcomeDetail(view: PlayerView): string {
  if (view.winner === view.me) return 'You found your five.';
  if (view.winner === null) return 'Nobody found their five.';
  return 'Your opponent found their five first.';
}

/** The phase instruction shown in the status bar. */
export function instructionText(view: PlayerView): string {
  if (view.phase === 'over') return outcomeText(view);
  if (!isMyTurn(view)) return STATUS.opponent;
  if (view.phase === 'reveal') return STATUS.reveal;
  if (view.phase === 'clue') return STATUS.clue;
  return STATUS.mustGuess;
}

export function turnText(view: PlayerView): string {
  if (view.phase === 'over') return 'Game over';
  return isMyTurn(view) ? 'Your turn' : `${opponentName(view)}’s turn`;
}

export function opponentName(view: PlayerView): string {
  return view.opponents[0]?.name || 'Opponent';
}

function actor(player: PlayerId, view: PlayerView): string {
  return player === view.me ? 'You' : 'Opponent';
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
    case 'guess':
      return `${actor(entry.player, view)} guessed ${entry.numbers.join(', ')}: ${
        entry.correct ? 'correct!' : 'wrong'
      }`;
    case 'end':
      if (entry.winner === null) return 'Game over: no winner';
      return entry.winner === view.me ? 'Game over: you win' : 'Game over: opponent wins';
  }
}
