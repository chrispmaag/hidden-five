import type {
  GameSession,
  Intent,
  PlayerView,
  RuleErrorCode,
  SessionStatus,
} from '../../src/engine/types';
import type { TableHandlers } from '../../src/ui/state';
import { vi, type Mock } from 'vitest';

/**
 * Hand-built PlayerView fixtures.
 *
 * My hidden stand is [7, 18, 24, 35, 46] (colors purple, blue, red, yellow, green).
 * These numbers are NOT part of the view: the UI must never show them.
 */
export const MY_SECRET = [7, 18, 24, 35, 46];
export const OPP_STAND = [3, 9, 15, 22, 31];
export const POOL = [12, 27, 50];

export function makeView(overrides: Partial<PlayerView> = {}): PlayerView {
  return {
    me: 0,
    myName: 'Ada',
    myStandColors: [1, 2, 3, 4, 0],
    myClues: [
      { kind: 'sort', tile: 41, notch: 4 },
      { kind: 'compare', tile: 33, slot: 0, same: false },
      { kind: 'compare', tile: 57, slot: 1, same: true },
    ],
    myGuessed: false,
    myEliminated: false,
    opponents: [
      {
        id: 1,
        name: 'Bob',
        stand: [...OPP_STAND],
        clues: [
          { kind: 'sort', tile: 20, notch: 3 },
          { kind: 'compare', tile: 44, slot: 1, same: false },
        ],
        guessed: false,
        eliminated: false,
      },
    ],
    pool: [...POOL],
    supplyCountByColor: [8, 7, 6, 5, 0],
    supplyCount: 26,
    current: 0,
    phase: 'reveal',
    turn: 4,
    winner: null,
    log: [
      { type: 'reveal', turn: 1, player: 0, tile: 12 },
      { type: 'sort', turn: 1, player: 0, tile: 41, notch: 4 },
      { type: 'reveal', turn: 2, player: 1, tile: 27 },
      { type: 'sort', turn: 2, player: 1, tile: 20, notch: 3 },
      { type: 'compare', turn: 3, player: 0, tile: 33, slot: 0, same: false },
    ],
    ...overrides,
  };
}

/** Every number visible to player 0 in makeView(). */
export const VISIBLE = [...OPP_STAND, ...POOL, 41, 33, 57, 20, 44];

export type MockHandlers = { [K in keyof TableHandlers]: Mock<TableHandlers[K]> };

export function makeHandlers(): MockHandlers {
  return {
    selectPoolTile: vi.fn<TableHandlers['selectPoolTile']>(),
    act: vi.fn<TableHandlers['act']>(),
    toggleCross: vi.fn<TableHandlers['toggleCross']>(),
    setNote: vi.fn<TableHandlers['setNote']>(),
    openGuess: vi.fn<TableHandlers['openGuess']>(),
    closeGuess: vi.fn<TableHandlers['closeGuess']>(),
    setGuessDraft: vi.fn<TableHandlers['setGuessDraft']>(),
    submitGuess: vi.fn<TableHandlers['submitGuess']>(),
    dismissToast: vi.fn<TableHandlers['dismissToast']>(),
    playAgain: vi.fn<TableHandlers['playAgain']>(),
    backToLobby: vi.fn<TableHandlers['backToLobby']>(),
  };
}

type ActResult = { ok: true } | { ok: false; code: RuleErrorCode | 'NETWORK'; error: string };

/** A scriptable in-memory GameSession. */
export class FakeSession implements GameSession {
  readonly me = 0 as const;
  intents: Intent[] = [];
  disposed = false;
  nextResult: ActResult = { ok: true };
  private viewCbs = new Set<(v: PlayerView) => void>();
  private statusCbs = new Set<(s: SessionStatus) => void>();
  private current: PlayerView | null;

  constructor(view: PlayerView | null = makeView()) {
    this.current = view;
  }

  subscribe(cb: (view: PlayerView) => void): () => void {
    this.viewCbs.add(cb);
    if (this.current) cb(this.current);
    return () => this.viewCbs.delete(cb);
  }
  onStatus(cb: (status: SessionStatus) => void): () => void {
    this.statusCbs.add(cb);
    return () => this.statusCbs.delete(cb);
  }
  async act(intent: Intent): Promise<ActResult> {
    this.intents.push(intent);
    return this.nextResult;
  }
  dispose(): void {
    this.disposed = true;
  }
  emit(view: PlayerView): void {
    this.current = view;
    this.viewCbs.forEach((cb) => cb(view));
  }
  status(s: SessionStatus): void {
    this.statusCbs.forEach((cb) => cb(s));
  }
}

export const q = (root: ParentNode, testid: string) =>
  root.querySelector<HTMLElement>(`[data-testid="${testid}"]`);

export function click(root: ParentNode, testid: string): void {
  const el = q(root, testid);
  if (!el) throw new Error(`no element ${testid}`);
  el.click();
}

export function typeInto(root: ParentNode, testid: string, value: string): void {
  const el = q(root, testid) as HTMLInputElement | null;
  if (!el) throw new Error(`no input ${testid}`);
  el.value = value;
  el.dispatchEvent(new Event('input', { bubbles: true }));
}

export const flush = () => new Promise((r) => setTimeout(r, 0));
