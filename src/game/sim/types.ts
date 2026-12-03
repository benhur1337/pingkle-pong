export type PlayerId = 0 | 1;

/** 0 = none, 1 = forehand, 2 = backhand */
export type SwingKind = 0 | 1 | 2;
export const FOREHAND = 1 as const;
export const BACKHAND = 2 as const;

export type Phase =
  | "waiting"
  | "countdown"
  | "serve"
  | "rally"
  | "point"
  | "gameOver";

export type PointReason =
  | "out"
  | "net"
  | "doubleBounce"
  | "kitchen"
  | "twoBounceRule"
  | "shortServe";

/**
 * Input in the player's own frame: mx > 0 is the player's right,
 * mz > 0 is toward the net. A swing is requested by bumping swingSeq,
 * which survives dropped or repeated network messages.
 */
export interface PlayerInput {
  mx: number;
  mz: number;
  swingSeq: number;
  swingKind: SwingKind;
}

export interface PlayerState {
  x: number;
  z: number;
  /** Last movement input, used to aim shots. */
  mx: number;
  mz: number;
  swingKind: SwingKind;
  swingT: number;
  swingHit: boolean;
  lastSwingSeq: number;
}

export interface BallState {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  /** Held by the server before a serve. */
  held: boolean;
  lastHitBy: PlayerId | -1;
  /** Ground bounces since the last hit. */
  bounces: number;
  touchedNet: boolean;
}

export interface PointResult {
  winner: PlayerId;
  reason: PointReason;
  /** The player who committed the fault (or failed to return the ball). */
  faultBy: PlayerId;
}

export interface GameState {
  tick: number;
  phase: Phase;
  phaseT: number;
  players: [PlayerState, PlayerState];
  ball: BallState;
  score: [number, number];
  server: PlayerId;
  /** Hits in the current rally, including the serve. */
  hits: number;
  lastPoint: PointResult | null;
  winner: PlayerId | -1;
}

export type GameEvent =
  | { type: "swing"; by: PlayerId; kind: SwingKind }
  | {
      type: "hit";
      by: PlayerId;
      kind: SwingKind;
      serve: boolean;
      x: number;
      y: number;
      z: number;
      speed: number;
    }
  | { type: "bounce"; x: number; z: number; speed: number }
  | { type: "net"; x: number; y: number }
  | ({ type: "point" } & PointResult)
  | { type: "gameOver"; winner: PlayerId };

export interface StepOptions {
  /** Lag compensation per player, in seconds (see findContact). */
  lag?: [number, number];
}

export const NO_INPUT: PlayerInput = { mx: 0, mz: 0, swingSeq: 0, swingKind: 0 };

/** +1 for player 0 (owns z > 0), -1 for player 1 (owns z < 0). */
export function sideOf(id: PlayerId): 1 | -1 {
  return id === 0 ? 1 : -1;
}

export function otherPlayer(id: PlayerId): PlayerId {
  return id === 0 ? 1 : 0;
}
