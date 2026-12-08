// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderLobby, sanitizeName } from '../../src/ui/lobby';
import { click, q, typeInto } from './fixtures';

let root: HTMLElement;
const handlers = () => ({ playAI: vi.fn(), createTable: vi.fn(), joinTable: vi.fn(), cancelHosting: vi.fn() });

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
    expect(q(root, 'hosting')!.hidden).toBe(true);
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

  it('empty name falls back to "Player"', () => {
    const h = handlers();
    renderLobby(root, {}, h);
    click(root, 'create-table');
    expect(h.createTable).toHaveBeenCalledWith('Player');
    expect(sanitizeName('   ')).toBe('Player');
  });

  it('join submits the trimmed code', () => {
    const h = handlers();
    renderLobby(root, {}, h);
    typeInto(root, 'name-input', 'Lin');
    typeInto(root, 'join-code-input', ' ab12 ');
    click(root, 'join-table');
    expect(h.joinTable).toHaveBeenCalledWith('ab12', 'Lin');
  });

  it('join without a code shows an error instead', () => {
    const h = handlers();
    renderLobby(root, {}, h);
    click(root, 'join-table');
    expect(h.joinTable).not.toHaveBeenCalled();
    expect(q(root, 'lobby-error')!.textContent).toMatch(/table code/i);
  });

  it('?join=CODE prefills the code and focuses Join', () => {
    renderLobby(root, { joinCode: 'XYZ9' }, handlers());
    expect((q(root, 'join-code-input') as HTMLInputElement).value).toBe('XYZ9');
    expect(document.activeElement).toBe(q(root, 'join-table'));
  });

  it('showHosting displays the code, share link and waiting message', () => {
    const h = handlers();
    const lobby = renderLobby(root, {}, h);
    lobby.showHosting('K7Q2', 'http://localhost:5199/?join=K7Q2&net=broadcast');
    expect(q(root, 'hosting')!.hidden).toBe(false);
    expect(q(root, 'table-code')!.textContent).toBe('K7Q2');
    expect(q(root, 'share-link')!.textContent).toBe('http://localhost:5199/?join=K7Q2&net=broadcast');
    expect(q(root, 'share-link')!.getAttribute('href')).toBe('http://localhost:5199/?join=K7Q2&net=broadcast');
    expect(q(root, 'waiting')!.textContent).toContain('Waiting for opponent…');
    click(root, 'cancel-hosting');
    expect(h.cancelHosting).toHaveBeenCalledOnce();
    lobby.hideHosting();
    expect(q(root, 'hosting')!.hidden).toBe(true);
  });

  it('setBusy disables the action buttons', () => {
    const lobby = renderLobby(root, {}, handlers());
    lobby.setBusy(true);
    expect((q(root, 'play-ai-easy') as HTMLButtonElement).disabled).toBe(true);
    lobby.setBusy(false);
    expect((q(root, 'play-ai-easy') as HTMLButtonElement).disabled).toBe(false);
  });
});
