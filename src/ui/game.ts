import type { GameSession, Intent, PlayerView } from '../engine/types';
import { h, clear } from './dom';
import { canGuess } from './format';
import { createUiState, parseGuess, type TableHandlers, type UiState } from './state';
import { renderTable } from './table';

export interface GameCallbacks {
  playAgain(): void;
  backToLobby(): void;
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
    renderTable(root, latest, ui, handlers);
    restoreFocus(root, focus);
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
    playAgain: () => callbacks.playAgain(),
    backToLobby: () => callbacks.backToLobby(),
  };

  const unsubView = session.subscribe((view) => {
    latest = view;
    const canClue = view.phase === 'clue' && view.current === view.me;
    if (ui.selected !== null && (!canClue || !view.pool.includes(ui.selected))) ui.selected = null;
    if (!canGuess(view)) ui.guessOpen = false;
    render();
  });
  const unsubStatus = session.onStatus((status) => {
    ui.connection = status;
    render();
  });
  render();

  return {
    view: () => latest,
    ui,
    dispose() {
      disposed = true;
      clearTimeout(toastTimer);
      unsubView();
      unsubStatus();
    },
  };
}

interface FocusSnapshot {
  testid: string;
  start: number | null;
  end: number | null;
}

function captureFocus(root: HTMLElement): FocusSnapshot | null {
  const active = document.activeElement as HTMLElement | null;
  if (!active || !root.contains(active)) return null;
  const testid = active.getAttribute('data-testid');
  if (!testid) return null;
  let start: number | null = null;
  let end: number | null = null;
  if (active instanceof HTMLInputElement) {
    try {
      start = active.selectionStart;
      end = active.selectionEnd;
    } catch {
      /* not a text input */
    }
  }
  return { testid, start, end };
}

function restoreFocus(root: HTMLElement, snap: FocusSnapshot | null): void {
  if (!snap) return;
  const el = root.querySelector<HTMLElement>(`[data-testid="${snap.testid}"]`);
  if (!el) return;
  el.focus();
  if (el instanceof HTMLInputElement && snap.start !== null) {
    try {
      el.setSelectionRange(snap.start, snap.end ?? snap.start);
    } catch {
      /* ignore */
    }
  }
}
