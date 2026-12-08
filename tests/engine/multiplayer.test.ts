import { describe, expect, it } from 'vitest';
import { applyAction, createGame, intentToAction, legalIntents, nextActivePlayer } from '../../src/engine/game';
import { candidateStands } from '../../src/engine/solver';
import { colorOf, tilesOfColor } from '../../src/engine/tiles';
import { projectView } from '../../src/engine/view';
import { makeRng, pick } from '../../src/engine/rng';
import { COLORS, type Action, type AILevel, type GameState, type PlayerId, type Result } from '../../src/engine/types';
import { playAIGame } from './sim';

// Four disjoint stands (one tile of each color, ascending) and a pool.
const STANDS = [
  [1, 7, 13, 19, 25],
  [26, 32, 38, 44, 50],
  [2, 8, 14, 20, 21],
  [3, 9, 15, 16, 22],
];
const POOL = [51, 52, 53, 54, 55];

function makeState(n: number, over: Partial<GameState> & { supply?: number[] } = {}): GameState {
  const base = createGame({ seed: 1, names: ['Ann', 'Bob', 'Cat', 'Dan'].slice(0, n), startingPlayer: 0 });
  const stands = STANDS.slice(0, n);
  const used = new Set([...stands.flat(), ...POOL]);
  return {
    ...base,
    players: base.players.map((p, i) => ({ ...p, stand: [...stands[i]] })),
    pool: [...POOL],
    supply: COLORS.flatMap((c) => tilesOfColor(c)).filter((x) => !used.has(x)),
    ...over,
  };
}

function ok(res: Result): GameState {
  if (!res.ok) throw new Error(`expected ok, got ${res.code}: ${res.error}`);
  return res.state;
}

const WRONG = [4, 10, 12, 18, 24];

describe('setup for 2..4 players', () => {
  for (const n of [2, 3, 4]) {
    it(`deals ${n} stands, 5 pool tiles and ${60 - 5 * n - 5} supply tiles`, () => {
      const starters = new Set<number>();
      for (let seed = 0; seed < 80; seed++) {
        const s = createGame({ seed, names: Array.from({ length: n }, (_, i) => `P${i}`) });
        expect(s.players).toHaveLength(n);
        expect(s.players.map((p) => p.id)).toEqual(Array.from({ length: n }, (_, i) => i));
        for (const p of s.players) {
          expect(p.stand).toHaveLength(5);
          expect([...p.stand].sort((a, b) => a - b)).toEqual(p.stand);
          expect(new Set(p.stand.map(colorOf)).size).toBe(5);
        }
        expect(s.pool.map(colorOf).sort()).toEqual([0, 1, 2, 3, 4]);
        expect(s.supply).toHaveLength(60 - 5 * n - 5);
        for (const c of COLORS) expect(s.supply.filter((x) => colorOf(x) === c)).toHaveLength(12 - n - 1);
        const all = [...s.players.flatMap((p) => p.stand), ...s.pool, ...s.supply];
        expect(new Set(all).size).toBe(60);
        expect(s.current).toBeGreaterThanOrEqual(0);
        expect(s.current).toBeLessThan(n);
        starters.add(s.current);
        expect(projectView(s, 0).playerCount).toBe(n);
      }
      expect(starters.size).toBe(n);
    });
  }

  it('validates the names list and starting player', () => {
    for (const names of [[], ['solo'], ['a', 'b', 'c', 'd', 'e']]) {
      expect(() => createGame({ seed: 1, names })).toThrow(RangeError);
    }
    expect(() => createGame({ seed: 1, names: 'ab' as unknown as string[] })).toThrow(RangeError);
    expect(() => createGame({ seed: 1, names: ['a', 'b', 'c'], startingPlayer: 3 })).toThrow(RangeError);
    expect(createGame({ seed: 1, names: ['a', 'b', 'c'], startingPlayer: 2 }).current).toBe(2);
  });
});

describe('turn order with eliminations', () => {
  it('passes seat+1 with wrap-around and skips eliminated players', () => {
    let s = makeState(3, { phase: 'clue' });
    expect(nextActivePlayer(s, 0)).toBe(1);
    expect(nextActivePlayer(s, 2)).toBe(0);
    // Player 1 guesses wrong off-turn: eliminated, game continues, turn unchanged.
    s = ok(applyAction(s, { type: 'guess', player: 1, numbers: WRONG }));
    expect(s.phase).toBe('clue');
    expect(s.current).toBe(0);
    expect(s.turn).toBe(1);
    expect(s.winner).toBeNull();
    expect(s.players[1]).toMatchObject({ guessed: true, eliminated: true });
    s = ok(applyAction(s, { type: 'sort', player: 0, tile: 51 }));
    expect(s.current).toBe(2);
    expect(s.turn).toBe(2);
    s = ok(applyAction(s, { type: 'reveal', player: 2, color: 0 }));
    s = ok(applyAction(s, { type: 'sort', player: 2, tile: 52 }));
    expect(s.current).toBe(0);
    expect(s.turn).toBe(3);
  });

  it('a wrong guess in the middle of your own turn passes the turn at once', () => {
    let s = makeState(4);
    s = ok(applyAction(s, { type: 'reveal', player: 0, color: 3 }));
    const revealed = s.pool.at(-1)!;
    s = ok(applyAction(s, { type: 'guess', player: 0, numbers: WRONG }));
    expect(s.players[0].eliminated).toBe(true);
    expect(s.current).toBe(1);
    expect(s.turn).toBe(2);
    expect(s.phase).toBe('reveal');
    expect(s.pool).toContain(revealed);
    expect(s.pool).toHaveLength(6);
    expect(s.log.at(-1)).toMatchObject({ type: 'guess', player: 0, correct: false, turn: 1 });
    // Eliminated players cannot act any more.
    expect(applyAction(s, { type: 'guess', player: 0, numbers: STANDS[0] })).toMatchObject({ ok: false, code: 'ALREADY_GUESSED' });
    expect(applyAction(s, { type: 'reveal', player: 0, color: 0 })).toMatchObject({ ok: false, code: 'NOT_YOUR_TURN' });
    // Their stand and clues remain visible.
    const v = projectView(s, 2);
    expect(v.opponents.map((o) => o.id)).toEqual([0, 1, 3]);
    expect(v.opponents[0]).toMatchObject({ stand: STANDS[0], eliminated: true, guessed: true });
  });

  it('the next phase is computed fresh: clue (with skipReveal) when only the pool is left', () => {
    let s = makeState(3, { supply: [], phase: 'clue', current: 2 });
    s = ok(applyAction(s, { type: 'guess', player: 2, numbers: WRONG }));
    expect(s.current).toBe(0);
    expect(s.phase).toBe('clue');
    expect(s.log.at(-1)).toEqual({ type: 'skipReveal', turn: 2, player: 0 });
  });

  it('a 3-player game continues after one elimination and ends when one player is left', () => {
    let s = makeState(3);
    s = ok(applyAction(s, { type: 'guess', player: 2, numbers: WRONG }));
    expect(s.phase).toBe('reveal');
    expect(s.winner).toBeNull();
    s = ok(applyAction(s, { type: 'guess', player: 0, numbers: WRONG }));
    expect(s.phase).toBe('over');
    expect(s.winner).toBe(1);
    expect(s.log.at(-1)).toEqual({ type: 'end', turn: 1, winner: 1 });
    expect(projectView(s, 2).finalStands).toEqual(STANDS.slice(0, 3));
  });

  it('a correct guess ends a 4-player game immediately', () => {
    let s = makeState(4);
    s = ok(applyAction(s, { type: 'guess', player: 1, numbers: WRONG }));
    s = ok(applyAction(s, { type: 'guess', player: 3, numbers: STANDS[3] }));
    expect(s.phase).toBe('over');
    expect(s.winner).toBe(3);
  });

  it('mustGuess chains: each wrong guess passes the forced guess on', () => {
    let s = makeState(4, { supply: [], pool: [], phase: 'mustGuess', current: 0 });
    for (const [p, next] of [
      [0, 1],
      [1, 2],
    ] as [PlayerId, PlayerId][]) {
      s = ok(applyAction(s, { type: 'guess', player: p, numbers: WRONG }));
      expect(s.current).toBe(next);
      expect(s.phase).toBe('mustGuess');
      expect(applyAction(s, { type: 'sort', player: next, tile: 51 })).toMatchObject({ ok: false, code: 'WRONG_PHASE' });
    }
    s = ok(applyAction(s, { type: 'guess', player: 2, numbers: WRONG }));
    expect(s.phase).toBe('over');
    expect(s.winner).toBe(3);
  });

  it('rejects seats that do not exist in this game', () => {
    const a: Action = { type: 'guess', player: 2, numbers: STANDS[2] };
    expect(applyAction(makeState(2), a)).toMatchObject({ ok: false, code: 'UNKNOWN_PLAYER' });
    expect(applyAction(makeState(3), a)).toMatchObject({ ok: true });
    expect(applyAction(makeState(4), { type: 'reveal', player: 4 as PlayerId, color: 0 })).toMatchObject({
      ok: false,
      code: 'UNKNOWN_PLAYER',
    });
    expect(() => projectView(makeState(3), 3)).toThrow();
  });
});

describe('solver and AI with more players', () => {
  it('property: the true stand is always a candidate at 4 players (random play incl. wrong guesses)', () => {
    for (let seed = 0; seed < 25; seed++) {
      let s = createGame({ seed, names: ['a', 'b', 'c', 'd'] });
      const rand = makeRng(seed + 500);
      for (let step = 0; step < 200 && s.phase !== 'over'; step++) {
        for (const p of [0, 1, 2, 3] as PlayerId[]) {
          const v = projectView(s, p);
          expect(candidateStands(v)).toContainEqual(s.players[p].stand);
        }
        // Occasionally a random non-current player gambles wrongly.
        if (rand() < 0.03) {
          const p = pick(rand, s.players.filter((pl) => !pl.guessed && pl.id !== s.current)).id;
          s = ok(applyAction(s, { type: 'guess', player: p, numbers: WRONG }));
          continue;
        }
        const intents = legalIntents(projectView(s, s.current));
        if (intents.length === 0) break; // mustGuess
        s = ok(applyAction(s, intentToAction(pick(rand, intents), s.current)));
      }
    }
  });

  const MIXES: AILevel[][] = [
    ['hard', 'hard', 'hard'],
    ['easy', 'easy', 'easy'],
    ['easy', 'hard', 'easy'],
    ['hard', 'hard', 'hard', 'hard'],
    ['easy', 'easy', 'easy', 'easy'],
    ['hard', 'easy', 'hard', 'easy'],
  ];
  for (const levels of MIXES) {
    it(`AI vs AI at ${levels.length} players (${levels.join('/')}): legal intents, every game ends with a winner`, () => {
      for (let seed = 1; seed <= 25; seed++) {
        const end = playAIGame(seed, levels);
        expect(end.phase).toBe('over');
        expect(end.winner).not.toBeNull();
        expect(end.players[end.winner!].eliminated).toBe(false);
      }
    });
  }
});
