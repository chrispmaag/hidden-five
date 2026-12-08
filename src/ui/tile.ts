import { COLOR_NAMES, type Color, type Dots } from '../engine/types';
import { h } from './dom';

/**
 * Tile helpers. Color and dots are computed locally (same formula as the
 * contract in types.ts) so the UI does not depend on engine internals.
 */

/** Per-color shape glyph, so colors stay distinguishable without hue. */
export const COLOR_GLYPHS: readonly string[] = ['▲', '◆', '●', '■', '★'];

export function colorOf(n: number): Color {
  return ((n - 1) % 5) as Color;
}

export function dotsOf(n: number): Dots {
  const c = colorOf(n);
  const k = Math.floor((n - 1) / 5);
  return (((2 * k + c) % 3) + 1) as Dots;
}

export function colorName(c: Color | number): string {
  return COLOR_NAMES[c] ?? `color ${c}`;
}

/** The 12 numbers of one color, ascending. */
export function numbersOfColor(c: Color | number): number[] {
  return Array.from({ length: 12 }, (_, k) => c + 1 + 5 * k);
}

export function tileLabel(n: number): string {
  const d = dotsOf(n);
  return `${n}, ${colorName(colorOf(n))}, ${d} dot${d === 1 ? '' : 's'}`;
}

export function glyph(c: Color | number): HTMLElement {
  return h('span', { class: 'glyph', 'aria-hidden': 'true', text: COLOR_GLYPHS[c] });
}

export function pips(count: number): HTMLElement {
  const wrap = h('span', { class: 'pips', 'aria-hidden': 'true' });
  for (let i = 0; i < count; i++) wrap.appendChild(h('i', { class: 'pip' }));
  return wrap;
}

export type TileSize = 'lg' | 'md' | 'sm';

export interface TileOptions {
  size?: TileSize;
  testid?: string;
  className?: string;
  /** Render as a <button> (for selectable tiles). */
  button?: boolean;
  label?: string;
}

/** A face-up tile: number, 1–3 pips and the color glyph. */
export function tileFace(n: number, opts: TileOptions = {}): HTMLElement {
  const c = colorOf(n);
  const cls = `tile c${c} tile-${opts.size ?? 'md'}${opts.className ? ' ' + opts.className : ''}`;
  const label = opts.label ?? tileLabel(n);
  const el = opts.button
    ? h('button', { type: 'button', class: cls, 'aria-label': label })
    : h('div', { class: cls, role: 'img', 'aria-label': label });
  el.setAttribute('data-n', String(n));
  if (opts.testid) el.setAttribute('data-testid', opts.testid);
  el.append(glyph(c), h('span', { class: 'tile-num', 'aria-hidden': 'true', text: n }), pips(dotsOf(n)));
  return el;
}

/** A hidden tile: only its color is known. Never carries a number. */
export function tileBack(c: Color, opts: TileOptions = {}): HTMLElement {
  const cls = `tile tile-back c${c} tile-${opts.size ?? 'md'}${opts.className ? ' ' + opts.className : ''}`;
  const label = opts.label ?? `Hidden ${colorName(c)} tile`;
  const el = opts.button
    ? h('button', { type: 'button', class: cls, 'aria-label': label })
    : h('div', { class: cls, role: 'img', 'aria-label': label });
  if (opts.testid) el.setAttribute('data-testid', opts.testid);
  el.append(glyph(c), h('span', { class: 'tile-num', 'aria-hidden': 'true', text: '?' }));
  return el;
}
