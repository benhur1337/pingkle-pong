import type { GameEvent, GameState, SwingKind } from "../sim";

/** A game event with a monotonically increasing id, so repeats can be ignored. */
export interface StampedEvent {
  id: number;
  e: GameEvent;
}

export type GuestMsg =
  | {
      t: "in";
      /** Input sequence number, acknowledged by the host for reconciliation. */
      seq: number;
      mx: number;
      mz: number;
      sw: number;
      sk: SwingKind;
      /** The guest's measured round-trip time in ms, for lag compensation. */
      rtt: number;
    }
  | { t: "ping"; id: number }
  | { t: "rematch" };

export type HostMsg =
  | { t: "snap"; s: GameState; ack: number; ev: StampedEvent[] }
  | { t: "pong"; id: number }
  | { t: "full" };

export type Msg = GuestMsg | HostMsg;

export const SNAPSHOT_EVERY_TICKS = 2; // 30 Hz
export const INTERP_DELAY = 0.085; // seconds the guest renders in the past
export const MAX_LAG_COMP = 0.22; // seconds
export const STALE_AFTER_MS = 3000;

const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const CODE_LENGTH = 5;

export function makeRoomCode(): string {
  const bytes = new Uint32Array(CODE_LENGTH);
  crypto.getRandomValues(bytes);
  let code = "";
  for (const b of bytes) code += CODE_ALPHABET[b % CODE_ALPHABET.length];
  return code;
}

export function normalizeRoomCode(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 8);
}
