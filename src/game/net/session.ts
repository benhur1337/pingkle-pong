import type { GameEvent, GameState, PlayerId, SwingKind } from "../sim";
import type { TransportStatus } from "./transport";

export type ConnectionState =
  | TransportStatus
  /** Connected, but nothing has been heard from the other player for a while. */
  | { kind: "stalled" };

export interface SessionCallbacks {
  onEvent(event: GameEvent): void;
  /** Called whenever the authoritative state advances (not every frame). */
  onState(state: GameState): void;
  onConnection(state: ConnectionState): void;
  onPing(ms: number): void;
}

/** What the scene and UI need from either side of a match. */
export interface Session {
  readonly localId: PlayerId;
  setMove(mx: number, mz: number): void;
  swing(kind: SwingKind): void;
  rematch(): void;
  /** State to draw this frame. The object is reused between calls. */
  getView(): GameState;
  dispose(): void;
}

export function cloneState(s: GameState): GameState {
  return {
    ...s,
    players: [{ ...s.players[0] }, { ...s.players[1] }],
    ball: { ...s.ball },
    score: [s.score[0], s.score[1]],
    lastPoint: s.lastPoint ? { ...s.lastPoint } : null,
  };
}

/** Fires a callback at a steady rate even when the tab is in the background. */
export function createTicker(hz: number, onTick: () => void): () => void {
  try {
    const src = `setInterval(() => postMessage(0), ${1000 / hz});`;
    const url = URL.createObjectURL(new Blob([src], { type: "text/javascript" }));
    const worker = new Worker(url);
    worker.onmessage = onTick;
    return () => {
      worker.terminate();
      URL.revokeObjectURL(url);
    };
  } catch {
    const id = setInterval(onTick, 1000 / hz);
    return () => clearInterval(id);
  }
}
