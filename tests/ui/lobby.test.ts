// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MAX_NAME_LENGTH } from '../../src/engine/types';
import { renderLobby, sanitizeName } from '../../src/ui/lobby';
import { click, q, typeInto } from './fixtures';

let root: HTMLElement;
const handlers = () => ({ playAI: vi.fn(), createTable: vi.fn(), joinTable: vi.fn() });

beforeEach(() => {
  document.body.innerHTML = '';
  root = document.createElement('div');
  document.body.appendChild(root);
});

describe('lobby', () => {
  it('renders title, how-to and every control', () => {
    renderLobby(root, {}, handlers());
    expect(root.querySelector('h1')!.textContent).toBe('Hidden Five');
    expect(root.querySelector('.howto')!.textContent!.length).toBeGreaterThan(40);
    for (const id of ['name-input', 'play-ai-easy', 'play-ai-hard', 'create-table', 'join-code-input', 'join-table']) {
      expect(q(root, id), id).not.toBeNull();
    }
    expect(q(root, 'play-ai-easy')!.textContent).toBe('Play vs Computer — Easy');
    expect(q(root, 'play-ai-hard')!.textContent).toBe('Play vs Computer — Hard');
    expect(root.querySelector('label[for="name-input"]')!.textContent).toBe('Your name');
    expect(q(root, 'name-input')!.getAttribute('maxlength')).toBe(String(MAX_NAME_LENGTH));
    expect(q(root, 'name-error')!.hidden).toBe(true);
    expect(root.textContent!.toLowerCase()).not.toContain('got five');
  });

  it('play buttons call playAI with the level and entered name', () => {
    const h = handlers();
    renderLobby(root, { defaultName: 'Old' }, h);
    expect((q(root, 'name-input') as HTMLInputElement).value).toBe('Old');
    typeInto(root, 'name-input', '  Grace  ');
    click(root, 'play-ai-easy');
    click(root, 'play-ai-hard');
    expect(h.playAI.mock.calls).toEqual([
      ['easy', 'Grace'],
      ['hard', 'Grace'],
    ]);
  });

  it('an empty name prompts and focuses the name field instead of proceeding', () => {
    const h = handlers();
    renderLobby(root, {}, h);
    typeInto(root, 'name-input', '   ');
    for (const id of ['play-ai-easy', 'play-ai-hard', 'create-table']) {
      (q(root, 'name-error') as HTMLElement).hidden = true;
      click(root, id);
      expect(q(root, 'name-error')!.hidden, id).toBe(false);
      expect(q(root, 'name-error')!.textContent).toMatch(/name/i);
      expect(document.activeElement).toBe(q(root, 'name-input'));
    }
    typeInto(root, 'join-code-input', 'ABCDE');
    click(root, 'join-table');
    expect(h.playAI).not.toHaveBeenCalled();
    expect(h.createTable).not.toHaveBeenCalled();
    expect(h.joinTable).not.toHaveBeenCalled();
    // typing a name clears the prompt
    typeInto(root, 'name-input', 'Zoe');
    expect(q(root, 'name-error')!.hidden).toBe(true);
    click(root, 'create-table');
    expect(h.createTable).toHaveBeenCalledWith('Zoe');
  });

  it('sanitizeName trims, collapses spaces and caps the length', () => {
    expect(sanitizeName('   ')).toBe('');
    expect(sanitizeName('  Ana   Lee ')).toBe('Ana Lee');
    expect(sanitizeName('x'.repeat(50)).length).toBe(MAX_NAME_LENGTH);
  });

  it('join submits the normalized code', () => {
    const h = handlers();
    renderLobby(root, {}, h);
    typeInto(root, 'name-input', 'Lin');
    typeInto(root, 'join-code-input', ' ab12c ');
    click(root, 'join-table');
    expect(h.joinTable).toHaveBeenCalledWith('AB12C', 'Lin');
  });

  it('join without a code shows an error instead', () => {
    const h = handlers();
    renderLobby(root, { defaultName: 'Lin' }, h);
    click(root, 'join-table');
    expect(h.joinTable).not.toHaveBeenCalled();
    expect(q(root, 'lobby-error')!.textContent).toMatch(/table code/i);
  });

  it('?join=CODE prefills the code and focuses Join', () => {
    renderLobby(root, { joinCode: 'XYZ9Q' }, handlers());
    expect((q(root, 'join-code-input') as HTMLInputElement).value).toBe('XYZ9Q');
    expect(document.activeElement).toBe(q(root, 'join-table'));
  });

  it('setBusy disables the action buttons', () => {
    const lobby = renderLobby(root, {}, handlers());
    lobby.setBusy(true);
    expect((q(root, 'play-ai-easy') as HTMLButtonElement).disabled).toBe(true);
    lobby.setBusy(false);
    expect((q(root, 'play-ai-easy') as HTMLButtonElement).disabled).toBe(false);
  });
});
