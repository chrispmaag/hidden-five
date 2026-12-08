/**
 * Wire protocol between the authoritative host and a guest.
 *
 *   guest → host   {t:'hello', name}        ask for a seat (resent until welcomed; idempotent)
 *                  {t:'act', id, intent}    submit an intent for the guest's own seat
 *   host → guest   {t:'welcome', me}        seat assignment; sent again if start() renumbers seats
 *                  {t:'seats', seats}       the whole table (TableSeat[]) after every change
 *                  {t:'view', view}         latest PlayerView for the guest's seat
 *                  {t:'ack', id, result}    rule result for act `id` (sent after the view)
 *                  {t:'reject', reason}     'full' (4 seats taken) or 'started'; link then closes
 *   either way     {t:'ping'}               heartbeat (consumed by withHeartbeat)
 *
 * The guest never names a player id: the host always acts for the seat
 * bound to the connection, so a guest cannot act for another seat.
 */
import {
  STAND_SIZE,
  type Color,
  type Intent,
  type PlayerId,
  type PlayerView,
  type RuleErrorCode,
  type TableSeat,
} from '../engine/types';

export type ActResult = { ok: true } | { ok: false; code: RuleErrorCode | 'NETWORK'; error: string };

export type GuestToHost = { t: 'hello'; name: string } | { t: 'act'; id: number; intent: Intent };

export type HostToGuest =
  | { t: 'welcome'; me: PlayerId }
  | { t: 'seats'; seats: TableSeat[] }
  | { t: 'view'; view: PlayerView }
  | { t: 'ack'; id: number; result: ActResult }
  | { t: 'reject'; reason: RejectReason };

export type RejectReason = 'full' | 'started';

/** User-facing text for a rejection (joinOnline rejects with an Error carrying this message). */
export function rejectMessage(reason: string): string {
  if (reason === 'full') return 'This table is full (4 players).';
  if (reason === 'started') return 'This game has already started.';
  return `The host refused the connection (${reason}).`;
}

export type PingMessage = { t: 'ping' };

export type NetMessage = GuestToHost | HostToGuest | PingMessage;

export function networkError(error: string): ActResult {
  return { ok: false, code: 'NETWORK', error };
}

/**
 * Runtime check + normalisation of an intent arriving from an untrusted peer.
 * Copies only known fields; returns null if the shape is unusable. Field
 * VALUES are validated by the rules engine (which returns proper rule codes).
 */
export function sanitizeIntent(raw: unknown): Intent | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  switch (r.type) {
    case 'reveal':
      return { type: 'reveal', color: r.color as Color };
    case 'sort':
      return { type: 'sort', tile: r.tile as number };
    case 'compare':
      return { type: 'compare', tile: r.tile as number, slot: r.slot as number };
    case 'guess':
      // Cap the copy: anything longer than 5 is invalid anyway (and still fails validation at 6).
      return {
        type: 'guess',
        numbers: Array.isArray(r.numbers) ? r.numbers.slice(0, STAND_SIZE + 1) : (r.numbers as number[]),
      };
    default:
      return null;
  }
}

/** Loose structural check of an incoming message's tag. */
export function messageTag(msg: unknown): string | null {
  return msg && typeof msg === 'object' && typeof (msg as { t?: unknown }).t === 'string' ? (msg as { t: string }).t : null;
}
