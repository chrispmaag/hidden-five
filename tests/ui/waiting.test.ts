// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderWaitingRoom, type WaitingModel } from '../../src/ui/waiting';
import { click, q, seat } from './fixtures';

let root: HTMLElement;
beforeEach(() => {
  document.body.innerHTML = '';
  root = document.createElement('div');
  document.body.appendChild(root);
});

const model = (over: Partial<WaitingModel> = {}): WaitingModel => ({
  code: 'K7Q2M',
  link: 'http://localhost:5199/?join=K7Q2M&net=broadcast',
  seats: [seat(0, 'Ana')],
  myId: 0,
  isHost: true,
  status: 'waiting',
  error: null,
  starting: false,
  ...over,
});

describe('waiting room', () => {
  it('host alone: code, link, seat list and a disabled Start', () => {
    const handlers = { start: vi.fn(), leave: vi.fn() };
    renderWaitingRoom(root, model(), handlers);
    expect(q(root, 'table-code')!.textContent).toBe('K7Q2M');
    expect(q(root, 'share-link')!.textContent).toBe('http://localhost:5199/?join=K7Q2M&net=broadcast');
    expect(q(root, 'seat-count')!.textContent).toBe('Seats: 1/4');
    const me = q(root, 'seat-0')!;
    expect(me.textContent).toContain('Ana');
    expect(me.textContent).toContain('(host)');
    expect(me.textContent).toContain('(you)');
    expect((q(root, 'start-game') as HTMLButtonElement).disabled).toBe(true);
    expect(q(root, 'waiting-host')).toBeNull();
    click(root, 'leave-table');
    expect(handlers.leave).toHaveBeenCalledOnce();
  });

  it('host with 2+ seats: Start is enabled and calls start; errors are shown', () => {
    const handlers = { start: vi.fn(), leave: vi.fn() };
    renderWaitingRoom(root, model({ seats: [seat(0, 'Ana'), seat(1, 'Ben'), seat(2, 'Cy', { connected: false })] }), handlers);
    expect(q(root, 'seat-count')!.textContent).toBe('Seats: 3/4');
    expect(q(root, 'seat-1')!.textContent).toContain('Ben');
    expect(q(root, 'seat-1')!.textContent).not.toContain('(you)');
    expect(q(root, 'seat-2')!.textContent).toContain('disconnected');
    const start = q(root, 'start-game') as HTMLButtonElement;
    expect(start.disabled).toBe(false);
    start.click();
    expect(handlers.start).toHaveBeenCalledOnce();

    renderWaitingRoom(root, model({ seats: [seat(0, 'Ana'), seat(1, 'Ben')], error: 'Need at least 2 players.' }), handlers);
    expect(q(root, 'start-error')!.textContent).toBe('Need at least 2 players.');
  });

  it('guest: no Start button, waits for the host by name', () => {
    renderWaitingRoom(root, model({ seats: [seat(0, 'Ana'), seat(1, 'Ben')], myId: 1, isHost: false }), { start: vi.fn(), leave: vi.fn() });
    expect(q(root, 'start-game')).toBeNull();
    expect(q(root, 'waiting-host')!.textContent).toContain('Waiting for Ana to start…');
    expect(q(root, 'seat-1')!.textContent).toContain('(you)');
    expect(q(root, 'seat-0')!.textContent).not.toContain('(you)');
    expect(q(root, 'leave-table')).not.toBeNull();
  });

  it('renders seat names as text, not HTML', () => {
    renderWaitingRoom(root, model({ seats: [seat(0, '<img src=x>'), seat(1, '<b>B</b>')] }), { start: vi.fn(), leave: vi.fn() });
    expect(root.querySelector('img')).toBeNull();
    expect(root.querySelector('b')).toBeNull();
    expect(q(root, 'seat-0')!.textContent).toContain('<img src=x>');
  });
});
