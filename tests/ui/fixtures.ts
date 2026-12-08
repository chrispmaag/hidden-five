import type {
  GameSession,
  Intent,
  PlayerId,
  PlayerView,
  RuleErrorCode,
  SessionStatus,
  StartResult,
  TableSeat,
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
    playerCount: 2,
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

/**
 * 4-player view from seat 1 ("Cy"). Seats: 0 Ana (host), 1 Cy (me), 2 Dee, 3 Eli.
 * Eli guessed wrong and is out. Turn order after me: Dee, Eli, Ana.
 */
export const STANDS4: Record<number, number[]> = {
  0: [2, 8, 14, 20, 26],
  1: [...MY_SECRET],
  2: [6, 17, 23, 29, 40],
  3: [5, 11, 32, 38, 59],
};

export function makeView4(overrides: Partial<PlayerView> = {}): PlayerView {
  const opp = (id: PlayerId, name: string, extra: Partial<PlayerView['opponents'][number]> = {}) => ({
    id,
    name,
    stand: [...STANDS4[id]],
    clues: [],
    guessed: false,
    eliminated: false,
    ...extra,
  });
  return {
    me: 1,
    myName: 'Cy',
    playerCount: 4,
    myStandColors: [1, 2, 3, 4, 0],
    myClues: [{ kind: 'sort', tile: 41, notch: 4 }],
    myGuessed: false,
    myEliminated: false,
    opponents: [
      opp(0, 'Ana', { clues: [{ kind: 'compare', tile: 12, slot: 0, same: true }] }),
      opp(2, 'Dee'),
      opp(3, 'Eli', { guessed: true, eliminated: true }),
    ],
    pool: [27, 50],
    supplyCountByColor: [6, 6, 6, 6, 6],
    supplyCount: 30,
    current: 2,
    phase: 'clue',
    turn: 7,
    winner: null,
    log: [
      { type: 'reveal', turn: 1, player: 0, tile: 12 },
      { type: 'compare', turn: 1, player: 0, tile: 12, slot: 0, same: true },
      { type: 'reveal', turn: 2, player: 1, tile: 41 },
      { type: 'sort', turn: 2, player: 1, tile: 41, notch: 4 },
      { type: 'guess', turn: 3, player: 3, numbers: [5, 11, 32, 38, 58], correct: false },
      { type: 'reveal', turn: 4, player: 2, tile: 27 },
    ],
    ...overrides,
  };
}

export function seat(id: PlayerId, name: string, extra: Partial<TableSeat> = {}): TableSeat {
  return { id, name, isHost: id === 0, isAI: false, connected: true, ...extra };
}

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

export interface FakeOptions {
  me?: PlayerId;
  status?: SessionStatus;
  seats?: TableSeat[];
  /** Give the session a start() (host / vs-AI). */
  host?: boolean;
}

/** A scriptable in-memory GameSession. Like the real one, subscribe/onStatus/onSeats fire immediately. */
export class FakeSession implements GameSession {
  me: PlayerId;
  intents: Intent[] = [];
  disposed = false;
  nextResult: ActResult = { ok: true };
  startResult: StartResult = { ok: true };
  start?: Mock<() => StartResult>;
  private viewCbs = new Set<(v: PlayerView) => void>();
  private statusCbs = new Set<(s: SessionStatus) => void>();
  private seatCbs = new Set<(s: TableSeat[]) => void>();
  private current: PlayerView | null;
  private currentStatus: SessionStatus;
  private currentSeats: TableSeat[];

  constructor(view: PlayerView | null = makeView(), opts: FakeOptions = {}) {
    this.current = view;
    this.me = opts.me ?? view?.me ?? 0;
    this.currentStatus = opts.status ?? 'connected';
    this.currentSeats = opts.seats ?? [];
    if (opts.host) this.start = vi.fn(() => this.startResult);
  }

  subscribe(cb: (view: PlayerView) => void): () => void {
    this.viewCbs.add(cb);
    if (this.current) cb(this.current);
    return () => this.viewCbs.delete(cb);
  }
  onStatus(cb: (status: SessionStatus) => void): () => void {
    this.statusCbs.add(cb);
    cb(this.currentStatus);
    return () => this.statusCbs.delete(cb);
  }
  onSeats(cb: (seats: TableSeat[]) => void): () => void {
    this.seatCbs.add(cb);
    cb(this.currentSeats);
    return () => this.seatCbs.delete(cb);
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
    [...this.viewCbs].forEach((cb) => cb(view));
  }
  status(s: SessionStatus): void {
    this.currentStatus = s;
    [...this.statusCbs].forEach((cb) => cb(s));
  }
  seats(list: TableSeat[]): void {
    this.currentSeats = list;
    [...this.seatCbs].forEach((cb) => cb(list));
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
