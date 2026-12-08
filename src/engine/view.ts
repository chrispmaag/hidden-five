/**
 * projectView: the slice of GameState one player is allowed to know.
 * A player sees every other player's numbers, the pool, all clues, the log and
 * per-color supply counts, but only the COLORS of their own stand.
 * Every array is copied so a view never aliases engine state.
 */
import { COLORS, type GameState, type LogEntry, type OpponentView, type PlayerId, type PlayerView } from './types';
import { colorOf } from './tiles';

export function projectView(state: GameState, player: PlayerId): PlayerView {
  const me = state.players[player];
  if (!me) throw new RangeError(`Unknown player: ${String(player)}`);

  const opponents: OpponentView[] = state.players
    .filter((p) => p.id !== player)
    .map((p) => ({
      id: p.id,
      name: p.name,
      stand: [...p.stand],
      clues: p.clues.map((c) => ({ ...c })),
      guessed: p.guessed,
      eliminated: p.eliminated,
    }));

  const supplyCountByColor = COLORS.map(() => 0);
  for (const n of state.supply) supplyCountByColor[colorOf(n)]++;

  const view: PlayerView = {
    me: player,
    myName: me.name,
    myStandColors: me.stand.map(colorOf),
    myClues: me.clues.map((c) => ({ ...c })),
    myGuessed: me.guessed,
    myEliminated: me.eliminated,
    playerCount: state.players.length,
    opponents,
    pool: [...state.pool],
    supplyCountByColor,
    supplyCount: state.supply.length,
    current: state.current,
    phase: state.phase,
    turn: state.turn,
    winner: state.winner,
    log: state.log.map(copyEntry),
  };
  if (state.phase === 'over') view.finalStands = state.players.map((p) => [...p.stand]);
  return view;
}

function copyEntry(e: LogEntry): LogEntry {
  return e.type === 'guess' ? { ...e, numbers: [...e.numbers] } : { ...e };
}
