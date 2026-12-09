// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { guessResultText, guessResults, instructionText, logSentence, outcomeText, STATUS, wrongSlotLines } from '../../src/ui/format';
import { parseGuess } from '../../src/ui/state';
import { colorOf, dotsOf, numbersOfColor, tileBack, tileFace } from '../../src/ui/tile';
import { MY_SECRET, OPP_STAND, makeView } from './fixtures';

describe('tile helpers', () => {
  it('computes color and dots per the contract formula', () => {
    expect(colorOf(1)).toBe(0);
    expect(colorOf(5)).toBe(4);
    expect(colorOf(60)).toBe(4);
    for (let n = 1; n <= 60; n++) {
      expect(dotsOf(n)).toBe((Math.floor((n - 1) / 5) % 3) + 1);
    }
    expect(numbersOfColor(2)).toEqual([3, 8, 13, 18, 23, 28, 33, 38, 43, 48, 53, 58]);
  });

  it('tile faces carry number, pips and a glyph; backs carry only "?"', () => {
    const face = tileFace(33);
    expect(face.textContent).toContain('33');
    expect(face.querySelectorAll('.pip').length).toBe(dotsOf(33));
    expect(face.querySelector('.glyph')!.textContent).toBe('●');
    expect(face.getAttribute('aria-label')).toBe('33, blue, 1 dot');
    const back = tileBack(3);
    expect(back.textContent).toBe('■?');
    expect(back.hasAttribute('data-n')).toBe(false);
  });
});

describe('format', () => {
  it('status instructions per phase', () => {
    expect(instructionText(makeView({ phase: 'reveal' }))).toBe(STATUS.reveal);
    expect(instructionText(makeView({ phase: 'clue' }))).toBe(STATUS.clue);
    expect(instructionText(makeView({ phase: 'mustGuess' }))).toBe(STATUS.mustGuess);
    expect(instructionText(makeView({ current: 1 }))).toBe("Bob's turn\u2026");
    expect(outcomeText(makeView({ phase: 'over', winner: 0 }))).toBe('You win!');
    const bobRight = { type: 'guess' as const, turn: 5, player: 1 as const, numbers: [...OPP_STAND], correct: true };
    expect(outcomeText(makeView({ phase: 'over', winner: 1, log: [bobRight] }))).toBe('You lose \u2014 Bob found their five');
    const meWrong = { type: 'guess' as const, turn: 5, player: 0 as const, numbers: [7, 18, 24, 35, 51], correct: false };
    expect(outcomeText(makeView({ phase: 'over', winner: 1, log: [meWrong] }))).toBe('You lose \u2014 your guess was wrong');
    const otherWrong = { type: 'guess' as const, turn: 5, player: 2 as const, numbers: [1, 2, 3, 4, 5], correct: false };
    expect(outcomeText(makeView({ phase: 'over', winner: 1, log: [otherWrong] }))).toBe(
      'You lose \u2014 Bob is the last player standing',
    );
    expect(outcomeText(makeView({ phase: 'over', winner: null }))).toBe('You lose \u2014 nobody found their five');
  });

  it('log sentences', () => {
    const v = makeView();
    expect(logSentence({ type: 'reveal', turn: 1, player: 0, tile: 23 }, v)).toBe('You revealed 23');
    expect(logSentence({ type: 'sort', turn: 1, player: 1, tile: 37, notch: 3 }, v)).toBe('Bob sorted 37 into notch 3');
    expect(logSentence({ type: 'compare', turn: 1, player: 0, tile: 12, slot: 1, same: false }, v)).toBe(
      'You compared 12 with slot 2: different dots',
    );
    expect(logSentence({ type: 'compare', turn: 1, player: 1, tile: 12, slot: 0, same: true }, v)).toBe(
      'Bob compared 12 with slot 1: same dots',
    );
    expect(logSentence({ type: 'skipReveal', turn: 1, player: 1 }, v)).toMatch(/^Bob skipped/);
    expect(logSentence({ type: 'guess', turn: 1, player: 1, numbers: [1, 2, 3, 4, 5], correct: false }, v)).toBe(
      'Bob guessed 1, 2, 3, 4, 5: wrong \u2014 Bob is out',
    );
    expect(logSentence({ type: 'end', turn: 1, winner: 0 }, v)).toBe('Game over: you win');
    expect(logSentence({ type: 'end', turn: 1, winner: null }, v)).toBe('Game over: no winner');
  });
});

describe('parseGuess', () => {
  it('accepts 5 distinct numbers 1..60 and sorts them', () => {
    expect(parseGuess(['46', '7', '18', '24', '35'])).toEqual({ ok: true, numbers: [7, 18, 24, 35, 46] });
  });
  it('rejects blanks, out-of-range and duplicates', () => {
    expect(parseGuess(['1', '2', '3', '4', '']).ok).toBe(false);
    expect(parseGuess(['1', '2', '3', '4', '61']).ok).toBe(false);
    expect(parseGuess(['1', '2', '3', '4', '0']).ok).toBe(false);
    expect(parseGuess(['1', '2', '3', '4', '4']).ok).toBe(false);
    expect(parseGuess(['1', '2', '3', '4', 'x']).ok).toBe(false);
  });
});

describe('guess results', () => {
  const over = { phase: 'over' as const, finalStands: [MY_SECRET, OPP_STAND] };

  it('a wrong guess is compared slot by slot with the real stand', () => {
    // real: [7, 18, 24, 35, 46]; slots 2 and 5 are wrong
    const v = makeView({
      ...over,
      winner: 1,
      log: [{ type: 'guess', turn: 6, player: 0, numbers: [7, 13, 24, 35, 51], correct: false }],
    });
    const [r] = guessResults(v);
    expect(r).toEqual({ player: 0, correct: false, guessed: [7, 13, 24, 35, 51], actual: MY_SECRET, wrongSlots: [1, 4] });
    expect(guessResultText(r, v)).toBe('You guessed wrong and were eliminated: 2 of 5 numbers were wrong.');
    expect(wrongSlotLines(r)).toEqual(['Slot 2: guessed 13, actually 18', 'Slot 5: guessed 51, actually 46']);
  });

  it('a correct guess is a congratulation; other players are named', () => {
    const mine = makeView({ ...over, winner: 0, log: [{ type: 'guess', turn: 6, player: 0, numbers: MY_SECRET, correct: true }] });
    const [r] = guessResults(mine);
    expect(r.wrongSlots).toEqual([]);
    expect(guessResultText(r, mine)).toBe('Congratulations \u2014 you guessed all five numbers correctly!');
    const bob = makeView({ ...over, winner: 1, log: [{ type: 'guess', turn: 6, player: 1, numbers: OPP_STAND, correct: true }] });
    expect(guessResultText(guessResults(bob)[0], bob)).toBe('Bob guessed all five numbers correctly.');
    const bobWrong = makeView({
      ...over,
      winner: 0,
      log: [{ type: 'guess', turn: 6, player: 1, numbers: [3, 9, 15, 22, 36], correct: false }],
    });
    expect(guessResultText(guessResults(bobWrong)[0], bobWrong)).toBe('Bob guessed wrong and was eliminated: 1 of 5 numbers was wrong.');
  });

  it('no real stands before the game is over', () => {
    const v = makeView({ log: [{ type: 'guess', turn: 6, player: 0, numbers: [7, 13, 24, 35, 51], correct: false }] });
    expect(guessResults(v)[0].actual).toEqual([]);
    expect(guessResults(v)[0].wrongSlots).toEqual([]);
  });
});
