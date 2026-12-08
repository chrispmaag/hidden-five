import type { GameSession, Intent, PlayerId, PlayerView, TableSeat } from '../engine/types';
import { captureFocus, clear, h, restoreFocus } from './dom';
import { DOC_TITLE, DOC_TITLE_MY_TURN, canGuess, isMyTurn, newestPoolTile } from './format';
import { createUiState, parseGuess, resetForNewGame, type TableHandlers, type UiState } from './state';
import { renderTable } from './table';
import { syncAutoNotes } from './board';

export interface GameCallbacks {
  backToLobby(): void;
}

/**
 * Whether this browser may start games: the session exposes start() and,
 * if seats are known, the host seat is mine.
 */
export function isHostSession(session: GameSession, seats: TableSeat[], myId: PlayerId): boolean {
  if (typeof session.start !== 'function') return false;
  const host = seats.find((s) => s.isHost);
  return !host || host.id === myId;
}

export interface GameController {
  view(): PlayerView | null;
  ui: UiState;
  dispose(): void;
}

const TOAST_MS = 5000;

/**
 * Owns one game's UI: subscribes to the session, keeps the local UiState
 * (selection, manual crosses, notes, dialog) and re-renders on every change.
 */
export function mountGame(root: HTMLElement, session: GameSession, callbacks: GameCallbacks): GameController {
  const ui = createUiState();
  let latest: PlayerView | null = null;
  let toastTimer: ReturnType<typeof setTimeout> | undefined;
  let disposed = false;

  const render = () => {
    if (disposed) return;
    const focus = captureFocus(root);
    if (!latest) {
      clear(root);
      root.appendChild(
        ui.connection === 'disconnected'
          ? h(
              'div',
              { class: 'panel banner-error center', role: 'alert', testid: 'disconnected' },
              h('h2', { text: 'Connection lost' }),
              h('p', { text: 'Could not reach the table.' }),
              h('button', { type: 'button', class: 'btn', testid: 'back-to-lobby', onclick: () => callbacks.backToLobby(), text: 'Back to lobby' }),
            )
          : h('div', { class: 'panel center', role: 'status', testid: 'connecting', text: 'Connecting to the table…' }),
      );
      return;
    }
    syncAutoNotes(latest, ui);
    renderTable(root, latest, ui, handlers);
    restoreFocus(root, focus);
    // One-shot animations only apply to the render right after the change.
    ui.animate = { newTile: false, turnStart: false };
    setTitle(isMyTurn(latest));
  };

  const showToast = (message: string) => {
    ui.toast = message;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      ui.toast = null;
      render();
    }, TOAST_MS);
    render();
  };

  const act = async (intent: Intent) => {
    if (intent.type !== 'guess') ui.selected = null;
    render();
    try {
      const res = await session.act(intent);
      if (!res.ok) showToast(res.error || res.code);
    } catch (err) {
      showToast(err instanceof Error ? err.message : String(err));
    }
  };

  const handlers: TableHandlers = {
    selectPoolTile(n) {
      ui.selected = ui.selected === n ? null : n;
      render();
    },
    act(intent) {
      void act(intent);
    },
    toggleCross(n) {
      if (ui.manual.has(n)) ui.manual.delete(n);
      else ui.manual.add(n);
      render();
    },
    setNote(i, value) {
      ui.notes[i] = value;
      ui.noteAuto[i] = false;
    },
    openGuess() {
      if (!latest || !canGuess(latest)) return;
      ui.guessOpen = true;
      ui.guessError = null;
      ui.guessDraft = ui.notes.map((s) => s.trim());
      render();
      root.querySelector<HTMLElement>('[data-testid="guess-input-0"]')?.focus();
    },
    closeGuess() {
      ui.guessOpen = false;
      ui.guessError = null;
      render();
      root.querySelector<HTMLElement>('[data-testid="guess-open"]')?.focus();
    },
    setGuessDraft(i, value) {
      ui.guessDraft[i] = value;
    },
    submitGuess() {
      const parsed = parseGuess(ui.guessDraft);
      if (!parsed.ok) {
        ui.guessError = parsed.error;
        render();
        return;
      }
      ui.guessOpen = false;
      ui.guessError = null;
      void act({ type: 'guess', numbers: parsed.numbers });
    },
    dismissToast() {
      clearTimeout(toastTimer);
      ui.toast = null;
      render();
    },
    playAgain() {
      if (!session.start) return;
      try {
        const res = session.start();
        if (!res.ok) showToast(res.error);
      } catch (err) {
        showToast(err instanceof Error ? err.message : String(err));
      }
    },
    backToLobby: () => callbacks.backToLobby(),
  };

  const refreshHost = () => {
    ui.isHost = isHostSession(session, ui.seats, latest?.me ?? session.me);
  };

  const unsubView = session.subscribe((view) => {
    const prev = latest;
    if (prev && ((prev.phase === 'over' && view.phase !== 'over') || view.log.length < prev.log.length)) {
      resetForNewGame(ui);
    }
    ui.animate = {
      newTile: newestPoolTile(view) !== null && newestPoolTile(view) !== (prev ? newestPoolTile(prev) : null),
      turnStart: isMyTurn(view) && !(prev && isMyTurn(prev)),
    };
    latest = view;
    refreshHost();
    const canClue = view.phase === 'clue' && view.current === view.me;
    if (ui.selected !== null && (!canClue || !view.pool.includes(ui.selected))) ui.selected = null;
    if (!canGuess(view)) ui.guessOpen = false;
    render();
  });
  const unsubStatus = session.onStatus((status) => {
    ui.connection = status;
    render();
  });
  const unsubSeats = session.onSeats((seats) => {
    ui.seats = seats;
    refreshHost();
    render();
  });
  refreshHost();
  render();

  return {
    view: () => latest,
    ui,
    dispose() {
      disposed = true;
      setTitle(false);
      clearTimeout(toastTimer);
      unsubView();
      unsubStatus();
      unsubSeats();
    },
  };
}

function setTitle(myTurn: boolean): void {
  const title = myTurn ? DOC_TITLE_MY_TURN : DOC_TITLE;
  if (document.title !== title) document.title = title;
}
