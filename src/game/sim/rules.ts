import {
  BALL_R,
  HALF_L,
  HALF_W,
  KITCHEN,
  WIN_MARGIN,
  WIN_SCORE,
} from "./constants";
import {
  otherPlayer,
  sideOf,
  type GameState,
  type PlayerId,
  type PlayerState,
  type PointResult,
} from "./types";

/** Lines are in: a ball touching a line counts as inside the court. */
export function isInCourt(x: number, z: number): boolean {
  return Math.abs(x) <= HALF_W + BALL_R && Math.abs(z) <= HALF_L + BALL_R;
}

export function isInKitchen(p: PlayerState, id: PlayerId): boolean {
  return p.z * sideOf(id) < KITCHEN && Math.abs(p.x) <= HALF_W;
}

/**
 * Rules for a ground bounce during a rally. Returns the point result if the
 * bounce ends the rally, or null if play continues.
 */
export function judgeBounce(
  state: GameState,
  x: number,
  z: number,
): PointResult | null {
  const ball = state.ball;
  if (ball.lastHitBy === -1) return null;
  const hitter = ball.lastHitBy;
  const receiver = otherPlayer(hitter);

  if (ball.bounces >= 1) {
    // Second bounce: the receiver failed to return it.
    return { winner: hitter, reason: "doubleBounce", faultBy: receiver };
  }

  const landedOnHitterSide = z * sideOf(hitter) > 0;
  if (landedOnHitterSide) {
    return { winner: receiver, reason: "net", faultBy: hitter };
  }
  if (!isInCourt(x, z)) {
    return { winner: receiver, reason: "out", faultBy: hitter };
  }
  if (state.hits === 1 && Math.abs(z) < KITCHEN - BALL_R) {
    return { winner: receiver, reason: "shortServe", faultBy: hitter };
  }
  return null;
}

/**
 * Rules for striking the ball. Returns a fault if the hit is illegal,
 * or null if it is a fair shot.
 */
export function judgeHit(state: GameState, id: PlayerId): PointResult | null {
  const ball = state.ball;
  if (ball.held || ball.bounces > 0) return null;
  // Volley (ball has not bounced since the opponent hit it)
  const opponent = otherPlayer(id);
  if (state.hits < 3) {
    // Two-bounce rule: the return of serve and the shot after it must bounce first.
    return { winner: opponent, reason: "twoBounceRule", faultBy: id };
  }
  if (isInKitchen(state.players[id], id)) {
    return { winner: opponent, reason: "kitchen", faultBy: id };
  }
  return null;
}

export function matchWinner(score: [number, number]): PlayerId | -1 {
  const [a, b] = score;
  if (a >= WIN_SCORE && a - b >= WIN_MARGIN) return 0;
  if (b >= WIN_SCORE && b - a >= WIN_MARGIN) return 1;
  return -1;
}
