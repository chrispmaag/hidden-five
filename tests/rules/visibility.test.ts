import { describe, it, expect } from 'vitest';
import { createGame } from '../../src/engine/game';
import { projectView } from '../../src/engine/view';
import { decideAI } from '../../src/engine/ai';
import type { Action, AILevel, GameState, Intent, PlayerId, PlayerView } from '../../src/engine/types';
import {
  NAMES,
  act,
  buildState,
  clone,
  colorOf,
  deepFreeze,
  mulberry32,
  newGame,
  other,
  playRandom,
  supplyCounts,
} from './helpers';

const PLAYERS: PlayerId[] = [0, 1];

/** A handful of states across a game: start, clue step, mid-game, supply exhausted, mustGuess. */
function sampleStates(seed: number): GameState[] {
  const out: GameState[] = [];
  const start = newGame(seed, (seed % 2) as PlayerId);
  out.push(start);
  let n = 0;
  const end = playRandom(start, mulberry32(seed), Infinity, (_p, _a, next) => {
    n++;
    if (n === 1 || n === 37 || n === 64 || next.supply.length === 0) out.push(next);
  });
  out.push(end); // mustGuess
  return out;
}

/** Tile numbers that a view shows in its tile-bearing fields. */
function tilesShown(v: PlayerView): number[] {
  const out = [...v.pool, ...v.myClues.map((c) => c.tile)];
  for (const o of v.opponents) out.push(...o.stand, ...o.clues.map((c) => c.tile));
  for (const e of v.log) {
    if ('tile' in e) out.push(e.tile);
    if (e.type === 'guess') out.push(...e.numbers);
  }
  return out;
}

/** Recursively collect every object key with its path. */
function keyPaths(x: unknown, path = '$', out: string[] = []): string[] {
  if (Array.isArray(x)) x.forEach((v, i) => keyPaths(v, `${path}[${i}]`, out));
  else if (x && typeof x === 'object') {
    for (const [k, v] of Object.entries(x)) {
      out.push(`${path}.${k}`);
      keyPaths(v, `${path}.${k}`, out);
    }
  }
  return out;
}

/**
 * A state that differs from `s` only in `me`'s hidden numbers (same colors in
 * the same slots, still ascending), the supply's identities/order (same count
 * per color), the RNG state and the seed. `me` must not be able to tell them apart.
 */
function hiddenVariant(s: GameState, me: PlayerId): { variant: GameState; swaps: number } {
  const stand = [...s.players[me].stand];
  let supply = [...s.supply];
  let swaps = 0;
  for (let i = 0; i < 5; i++) {
    const lo = i === 0 ? 0 : stand[i - 1];
    const hi = i === 4 ? 61 : stand[i + 1];
    const cand = supply.find((n) => colorOf(n) === colorOf(stand[i]) && n > lo && n < hi);
    if (cand === undefined) continue;
    supply = supply.map((n) => (n === cand ? stand[i] : n));
    stand[i] = cand;
    swaps++;
  }
  supply.reverse();
  return {
    swaps,
    variant: {
      ...s,
      seed: s.seed + 1000,
      rng: (s.rng ^ 0x5bd1e995) >>> 0,
      supply,
      players: s.players.map((p) => (p.id === me ? { ...p, stand } : p)),
    },
  };
}

describe('Visibility', () => {
  it('R-26 a view shows opponent stand, pool, all clues, log, supply counts and own stand colors', () => {
    for (const seed of [1, 2, 3]) {
      for (const s of sampleStates(seed)) {
        for (const me of PLAYERS) {
          const v = projectView(s, me);
          const opp = other(me);
          expect(v.me).toBe(me);
          expect(v.myName).toBe(s.players[me].name);
          expect(v.myStandColors).toEqual(s.players[me].stand.map(colorOf));
          expect(v.myClues).toEqual(s.players[me].clues);
          expect(v.myGuessed).toBe(s.players[me].guessed);
          expect(v.myEliminated).toBe(s.players[me].eliminated);
          expect(v.opponents).toHaveLength(1);
          expect(v.opponents[0]).toMatchObject({
            id: opp,
            name: s.players[opp].name,
            stand: s.players[opp].stand,
            clues: s.players[opp].clues,
            guessed: s.players[opp].guessed,
            eliminated: s.players[opp].eliminated,
          });
          expect(v.pool).toEqual(s.pool);
          expect(v.supplyCountByColor).toEqual(supplyCounts(s));
          expect(v.supplyCount).toBe(s.supply.length);
          expect(v.current).toBe(s.current);
          expect(v.phase).toBe(s.phase);
          expect(v.turn).toBe(s.turn);
          expect(v.winner).toBe(s.winner);
          expect(v.log).toEqual(s.log);
        }
      }
    }
  });

  it('R-27 a view never carries state-only fields (supply, players, rng, seed, own stand)', () => {
    for (const s of sampleStates(4)) {
      for (const me of PLAYERS) {
        const paths = keyPaths(JSON.parse(JSON.stringify(projectView(s, me))));
        for (const p of paths) {
          const key = p.slice(p.lastIndexOf('.') + 1);
          expect(['supply', 'players', 'rng', 'seed'], `forbidden key at ${p}`).not.toContain(key);
          if (key === 'stand') expect(p, `stand only allowed under opponents`).toMatch(/^\$\.opponents\[\d+\]\.stand$/);
          if (key === 'finalStands') expect(s.phase).toBe('over');
        }
      }
    }
  });

  it('R-27 tile fields in a live view never contain my own numbers or supply numbers', () => {
    for (const seed of [5, 6, 7, 8]) {
      for (const s of sampleStates(seed)) {
        for (const me of PLAYERS) {
          const hidden = new Set([...s.players[me].stand, ...s.supply]);
          const leaked = tilesShown(projectView(s, me)).filter((n) => hidden.has(n));
          expect(leaked, `seed ${seed} turn ${s.turn} player ${me}`).toEqual([]);
        }
      }
    }
  });

  it('R-27 states differing only in my hidden numbers, supply order/identity, rng and seed give me identical views', () => {
    let totalSwaps = 0;
    for (let seed = 1; seed <= 25; seed++) {
      for (const s of sampleStates(seed)) {
        for (const me of PLAYERS) {
          const { variant, swaps } = hiddenVariant(s, me);
          totalSwaps += swaps;
          expect(JSON.stringify(projectView(variant, me))).toBe(JSON.stringify(projectView(s, me)));
        }
      }
    }
    expect(totalSwaps).toBeGreaterThan(100); // the variants really did differ
  });

  it('R-28 finalStands is absent in every live phase', () => {
    const states = [...sampleStates(9), buildState({ pool: [], supply: [], phase: 'mustGuess' })];
    const phasesSeen = new Set<string>();
    for (const s of states) {
      phasesSeen.add(s.phase);
      for (const me of PLAYERS) {
        const v = projectView(s, me);
        expect(v.finalStands).toBeUndefined();
        expect(JSON.parse(JSON.stringify(v))).not.toHaveProperty('finalStands');
      }
    }
    expect([...phasesSeen].sort()).toEqual(['clue', 'mustGuess', 'reveal']);
  });

  it('R-28 finalStands shows every stand once the game is over', () => {
    const s = newGame(14, 0);
    const endings: Action[] = [
      { type: 'guess', player: 0, numbers: [...s.players[0].stand] }, // correct
      { type: 'guess', player: 1, numbers: [...s.players[0].stand] }, // wrong
    ];
    for (const a of endings) {
      const over = act(s, a);
      expect(over.phase).toBe('over');
      for (const me of PLAYERS) {
        expect(projectView(over, me).finalStands).toEqual([s.players[0].stand, s.players[1].stand]);
      }
    }
  });
});

// ---------------------------------------------------------------------------
// R-29 AI fair play
// ---------------------------------------------------------------------------

function toAction(intent: Intent, player: PlayerId): Action {
  return { ...intent, player } as Action;
}

function playAIGame(seed: number, levels: [AILevel, AILevel]): GameState {
  let s = createGame({ seed, names: NAMES });
  const rands = [mulberry32(seed * 7 + 1), mulberry32(seed * 7 + 2)];
  for (let step = 0; step < 400 && s.phase !== 'over'; step++) {
    const off = other(s.current);
    const offIntent = decideAI(deepFreeze(projectView(s, off)), levels[off], rands[off]);
    if (offIntent !== null) {
      expect(offIntent.type, 'off-turn AI may only guess').toBe('guess');
      s = act(s, toAction(offIntent, off));
      continue;
    }
    const cur = s.current;
    const intent = decideAI(deepFreeze(projectView(s, cur)), levels[cur], rands[cur]);
    expect(intent, `AI must act on its own turn (phase ${s.phase}, turn ${s.turn})`).not.toBeNull();
    s = act(s, toAction(intent!, cur)); // act() throws if the intent is illegal
  }
  return s;
}

describe('AI fair play', () => {
  const pairings: [AILevel, AILevel][] = [
    ['easy', 'easy'],
    ['hard', 'hard'],
    ['easy', 'hard'],
  ];
  for (const levels of pairings) {
    it(`R-29 ${levels[0]} vs ${levels[1]} AI: every intent is legal, AI acts on its turn, games finish`, () => {
      for (let seed = 1; seed <= 4; seed++) {
        const end = playAIGame(seed, levels);
        expect(end.phase).toBe('over');
        expect(end.winner === 0 || end.winner === 1).toBe(true);
        for (const p of PLAYERS) expect(decideAI(projectView(end, p), levels[p], mulberry32(1))).toBeNull();
      }
    }, 120_000);
  }

  for (const level of ['easy', 'hard'] as AILevel[]) {
    it(`R-29 ${level} AI must guess in mustGuess and its guess is well-formed`, () => {
      const s = buildState({ pool: [], supply: [], phase: 'mustGuess', current: 1, turn: 51 });
      const intent = decideAI(projectView(s, 1), level, mulberry32(3));
      expect(intent?.type).toBe('guess');
      const after = act(s, toAction(intent!, 1));
      expect(after.phase).toBe('over');
    });

    it(`R-29 ${level} AI decides from the view alone (plain JSON copy, indistinguishable hidden state)`, () => {
      for (let seed = 1; seed <= 6; seed++) {
        for (const s of sampleStates(seed).slice(0, 4)) {
          const me = s.current;
          const view = projectView(s, me);
          const base = decideAI(view, level, mulberry32(seed));
          // A JSON round-tripped, frozen copy has no hidden references back to the GameState.
          expect(decideAI(deepFreeze(clone(view)), level, mulberry32(seed))).toEqual(base);
          // A different hidden state that yields the same view gives the same decision.
          const { variant } = hiddenVariant(s, me);
          expect(decideAI(projectView(variant, me), level, mulberry32(seed))).toEqual(base);
        }
      }
    }, 60_000);
  }
});
