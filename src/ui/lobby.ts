import { MAX_NAME_LENGTH, type AILevel } from '../engine/types';
import { clear, h } from './dom';
import { COLOR_GLYPHS } from './tile';

export interface LobbyOptions {
  defaultName?: string;
  /** Prefill for the join code (from ?join=CODE); focuses the Join button. */
  joinCode?: string | null;
}

export interface LobbyHandlers {
  playAI(level: AILevel, name: string): void;
  createTable(name: string): void;
  joinTable(code: string, name: string): void;
}

export interface LobbyController {
  /** Informational status line ("Joining…"). Empty string clears it. */
  setStatus(text: string): void;
  setError(text: string): void;
  setBusy(busy: boolean): void;
  name(): string;
}

/** Collapse whitespace, trim and cap at MAX_NAME_LENGTH. May return ''. */
export function sanitizeName(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim().slice(0, MAX_NAME_LENGTH).trim();
}

export function normalizeCode(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export const NAME_PROMPT = 'Please enter your name first — it is shown to the other players.';

export function renderLobby(root: HTMLElement, opts: LobbyOptions, handlers: LobbyHandlers): LobbyController {
  clear(root);

  const nameError = h('p', { id: 'name-error', class: 'name-error', role: 'alert', testid: 'name-error', hidden: true });
  const nameInput = h('input', {
    id: 'name-input',
    type: 'text',
    testid: 'name-input',
    maxlength: MAX_NAME_LENGTH,
    autocomplete: 'nickname',
    spellcheck: 'false',
    placeholder: 'e.g. Ana',
    'aria-describedby': 'name-hint',
  });
  nameInput.value = (opts.defaultName ?? '').slice(0, MAX_NAME_LENGTH);
  const name = () => sanitizeName(nameInput.value);
  const showNameError = (show: boolean) => {
    nameError.hidden = !show;
    nameError.textContent = show ? NAME_PROMPT : '';
    if (show) nameInput.setAttribute('aria-invalid', 'true');
    else nameInput.removeAttribute('aria-invalid');
  };
  nameInput.addEventListener('input', () => {
    if (name()) showNameError(false);
  });
  /** Returns the name, or null after prompting for it. */
  const requireName = (): string | null => {
    const n = name();
    if (n) {
      showNameError(false);
      return n;
    }
    showNameError(true);
    nameInput.focus();
    return null;
  };

  const codeInput = h('input', {
    id: 'join-code-input',
    type: 'text',
    testid: 'join-code-input',
    autocomplete: 'off',
    spellcheck: 'false',
    autocapitalize: 'characters',
    placeholder: 'Table code',
  });
  codeInput.value = opts.joinCode ?? '';

  const errorEl = h('p', { class: 'form-error', role: 'alert', testid: 'lobby-error' });
  const statusEl = h('p', { class: 'muted', role: 'status', 'aria-live': 'polite', testid: 'lobby-status' });
  const setError = (text: string) => {
    errorEl.textContent = text;
  };

  const easy = h('button', { type: 'button', class: 'btn btn-primary', testid: 'play-ai-easy', text: 'Play vs Computer — Easy' });
  const hard = h('button', { type: 'button', class: 'btn btn-primary', testid: 'play-ai-hard', text: 'Play vs Computer — Hard' });
  const create = h('button', { type: 'button', class: 'btn', testid: 'create-table', text: 'Create online table' });
  const join = h('button', { type: 'submit', class: 'btn', testid: 'join-table', text: 'Join table' });
  const actionButtons = [easy, hard, create, join];

  const guarded = (fn: (name: string) => void) => () => {
    setError('');
    const n = requireName();
    if (n) fn(n);
  };
  easy.addEventListener('click', guarded((n) => handlers.playAI('easy', n)));
  hard.addEventListener('click', guarded((n) => handlers.playAI('hard', n)));
  create.addEventListener('click', guarded((n) => handlers.createTable(n)));

  const joinForm = h(
    'form',
    {
      class: 'join-row',
      novalidate: true,
      onsubmit: (e: Event) => {
        e.preventDefault();
        setError('');
        const n = requireName();
        if (!n) return;
        const code = normalizeCode(codeInput.value);
        if (!code) {
          setError('Enter a table code to join.');
          codeInput.focus();
          return;
        }
        handlers.joinTable(code, n);
      },
    },
    h('label', { class: 'sr-only', for: 'join-code-input', text: 'Table code' }),
    codeInput,
    join,
  );

  const logo = h('div', { class: 'logo', 'aria-hidden': 'true' }, COLOR_GLYPHS.map((g, c) => h('span', { class: `logo-tile c${c}`, text: g })));

  root.appendChild(
    h(
      'main',
      { class: 'lobby', testid: 'lobby' },
      h(
        'header',
        { class: 'lobby-head' },
        logo,
        h('h1', { text: 'Hidden Five' }),
        h(
          'p',
          { class: 'howto' },
          'You see everyone else’s five tiles but never your own. ',
          h('br'),
          'Reveal tiles, ask sort and dot-compare clues, then guess your five in ascending order: one chance only.',
        ),
      ),
      h(
        'div',
        { class: 'field name-field' },
        h('label', { for: 'name-input', text: 'Your name' }),
        nameInput,
        h('span', { id: 'name-hint', class: 'muted hint', text: `Shown next to your board. Up to ${MAX_NAME_LENGTH} characters.` }),
        nameError,
      ),
      h('section', { class: 'lobby-section', 'aria-labelledby': 'ai-title' }, h('h2', { id: 'ai-title', text: 'Solo vs the computer' }), h('div', { class: 'btn-row' }, easy, hard)),
      h(
        'section',
        { class: 'lobby-section', 'aria-labelledby': 'online-title' },
        h('h2', { id: 'online-title', text: 'Online table (2–4 players)' }),
        h('div', { class: 'btn-row' }, create),
        h('div', { class: 'or muted', text: 'or join a friend’s table' }),
        joinForm,
      ),
      statusEl,
      errorEl,
    ),
  );

  if (opts.joinCode) join.focus();

  return {
    setStatus(text) {
      statusEl.textContent = text;
    },
    setError,
    setBusy(busy) {
      for (const b of actionButtons) b.disabled = busy;
    },
    name,
  };
}
