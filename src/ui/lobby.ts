import type { AILevel } from '../engine/types';
import { append, clear, h } from './dom';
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
  cancelHosting?(): void;
}

export interface LobbyController {
  /** Show the hosted table code and share link, with "Waiting for opponent…". */
  showHosting(code: string, link: string): void;
  hideHosting(): void;
  /** Informational status line ("Joining…"). Empty string clears it. */
  setStatus(text: string): void;
  setError(text: string): void;
  setBusy(busy: boolean): void;
  name(): string;
}

export function sanitizeName(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim().slice(0, 24) || 'Player';
}

export function normalizeCode(raw: string): string {
  return raw.trim().replace(/\s+/g, '');
}

export function renderLobby(root: HTMLElement, opts: LobbyOptions, handlers: LobbyHandlers): LobbyController {
  clear(root);

  const nameInput = h('input', {
    id: 'name-input',
    type: 'text',
    testid: 'name-input',
    maxlength: 24,
    autocomplete: 'nickname',
    placeholder: 'Your name',
  });
  nameInput.value = opts.defaultName ?? '';
  const name = () => sanitizeName(nameInput.value);

  const codeInput = h('input', {
    id: 'join-code-input',
    type: 'text',
    testid: 'join-code-input',
    autocomplete: 'off',
    spellcheck: 'false',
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

  easy.addEventListener('click', () => {
    setError('');
    handlers.playAI('easy', name());
  });
  hard.addEventListener('click', () => {
    setError('');
    handlers.playAI('hard', name());
  });
  create.addEventListener('click', () => {
    setError('');
    handlers.createTable(name());
  });

  const joinForm = h(
    'form',
    {
      class: 'join-row',
      novalidate: true,
      onsubmit: (e: Event) => {
        e.preventDefault();
        const code = normalizeCode(codeInput.value);
        if (!code) {
          setError('Enter a table code to join.');
          codeInput.focus();
          return;
        }
        setError('');
        handlers.joinTable(code, name());
      },
    },
    h('label', { class: 'sr-only', for: 'join-code-input', text: 'Table code' }),
    codeInput,
    join,
  );

  const hosting = h('div', { class: 'hosting', hidden: true, testid: 'hosting' });

  const logo = h('div', { class: 'logo', 'aria-hidden': 'true' }, COLOR_GLYPHS.map((g, c) => h('span', { class: `logo-tile c${c}`, text: g })));

  const card = h(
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
        'You see your opponent’s five tiles but never your own. ',
        h('br'),
        'Reveal tiles, ask sort and dot-compare clues, then guess your five in ascending order: one chance only.',
      ),
    ),
    h('div', { class: 'field' }, h('label', { for: 'name-input', text: 'Your name' }), nameInput),
    h('section', { class: 'lobby-section', 'aria-labelledby': 'ai-title' }, h('h2', { id: 'ai-title', text: 'Solo' }), h('div', { class: 'btn-row' }, easy, hard)),
    h(
      'section',
      { class: 'lobby-section', 'aria-labelledby': 'online-title' },
      h('h2', { id: 'online-title', text: 'Online with a friend' }),
      h('div', { class: 'btn-row' }, create),
      hosting,
      h('div', { class: 'or muted', text: 'or join a friend’s table' }),
      joinForm,
    ),
    statusEl,
    errorEl,
  );
  root.appendChild(card);

  if (opts.joinCode) {
    join.focus();
  }

  const controller: LobbyController = {
    showHosting(code, link) {
      clear(hosting);
      const linkEl = h('a', { class: 'share-link', href: link, testid: 'share-link', target: '_blank', rel: 'noopener', text: link });
      const copyBtn = h('button', { type: 'button', class: 'btn btn-small', testid: 'copy-link', text: 'Copy link' });
      copyBtn.addEventListener('click', async () => {
        try {
          await navigator.clipboard.writeText(link);
          copyBtn.textContent = 'Copied!';
        } catch {
          copyBtn.textContent = 'Copy failed: select the link';
        }
      });
      append(hosting, [
        h('p', {}, 'Table code: ', h('strong', { class: 'table-code', testid: 'table-code', text: code })),
        h('p', { class: 'muted', text: 'Send this link to your opponent:' }),
        h('div', { class: 'share' }, linkEl, copyBtn),
        h('p', { class: 'waiting', role: 'status', testid: 'waiting' }, h('span', { class: 'spinner', 'aria-hidden': 'true' }), 'Waiting for opponent…'),
        handlers.cancelHosting
          ? h('button', { type: 'button', class: 'btn btn-ghost btn-small', testid: 'cancel-hosting', onclick: () => handlers.cancelHosting?.(), text: 'Cancel' })
          : null,
      ]);
      hosting.hidden = false;
    },
    hideHosting() {
      clear(hosting);
      hosting.hidden = true;
    },
    setStatus(text) {
      statusEl.textContent = text;
    },
    setError,
    setBusy(busy) {
      for (const b of actionButtons) b.disabled = busy;
    },
    name,
  };
  return controller;
}
