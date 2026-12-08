// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { instructionText, logSentence, outcomeText, STATUS } from '../../src/ui/format';
import { parseGuess } from '../../src/ui/state';
import { colorOf, dotsOf, numbersOfColor, tileBack, tileFace } from '../../src/ui/tile';
import { makeView } from './fixtures';

describe('tile helpers', () => {
  it('computes color and dots per the contract formula', () => {
    expect(colorOf(1)).toBe(0);
    expect(colorOf(5)).toBe(4);
    expect(colorOf(60)).toBe(4);
    for (let n = 1; n <= 60; n++) {
      const c = (n - 1) % 5;
      const k = Math.floor((n - 1) / 5);
      expect(dotsOf(n)).toBe(((2 * k + c) % 3) + 1);
    }
    expect(numbersOfColor(2)).toEqual([3, 8, 13, 18, 23, 28, 33, 38, 43, 48, 53, 58]);
  });

  it('tile faces carry number, pips and a glyph; backs carry only "?"', () => {
    const face = tileFace(33);
    expect(face.textContent).toContain('33');
    expect(face.querySelectorAll('.pip').length).toBe(dotsOf(33));
    expect(face.querySelector('.glyph')!.textContent).toBe('●');
    expect(face.getAttribute('aria-label')).toBe('33, blue, 3 dots');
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
    expect(instructionText(makeView({ current: 1 }))).toBe('Opponent’s turn…');
    expect(outcomeText(makeView({ phase: 'over', winner: 0 }))).toBe('You win!');
    expect(outcomeText(makeView({ phase: 'over', winner: 1 }))).toBe('You lose');
  });

  it('log sentences', () => {
    const v = makeView();
    expect(logSentence({ type: 'reveal', turn: 1, player: 0, tile: 23 }, v)).toBe('You revealed 23');
    expect(logSentence({ type: 'sort', turn: 1, player: 1, tile: 37, notch: 3 }, v)).toBe('Opponent sorted 37 into notch 3');
    expect(logSentence({ type: 'compare', turn: 1, player: 0, tile: 12, slot: 1, same: false }, v)).toBe(
      'You compared 12 with slot 2: different dots',
    );
    expect(logSentence({ type: 'compare', turn: 1, player: 1, tile: 12, slot: 0, same: true }, v)).toBe(
      'Opponent compared 12 with slot 1: same dots',
    );
    expect(logSentence({ type: 'skipReveal', turn: 1, player: 1 }, v)).toMatch(/^Opponent skipped/);
    expect(logSentence({ type: 'guess', turn: 1, player: 1, numbers: [1, 2, 3, 4, 5], correct: false }, v)).toBe(
      'Opponent guessed 1, 2, 3, 4, 5: wrong',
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
