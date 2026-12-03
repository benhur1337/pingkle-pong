import {
  AIM_X,
  BACKHAND_ERROR_FACTOR,
  BALL_R,
  COURT_W,
  DRAG,
  DRIVE_SPEED_BACK,
  DRIVE_SPEED_FORE,
  DROP_SPEED,
  GRAVITY,
  HALF_L,
  KITCHEN,
  LOB_SPEED,
  NET_CLEARANCE,
  NET_H,
  REACH_BACK_Z,
  REACH_FAR_X,
  REACH_FRONT_Z,
  REACH_MAX_Y,
  REACH_NEAR_X,
  SERVE_SPEED,
  SMASH_BOOST,
  SMASH_HEIGHT,
  STRETCH_ERROR_Z,
  SWEET_X,
  SWEET_Z,
  SWING_ACTIVE_END,
  SWING_ACTIVE_START,
  TIMING_ERROR_X,
} from "./constants";
import {
  FOREHAND,
  sideOf,
  type BallState,
  type PlayerId,
  type PlayerState,
  type SwingKind,
} from "./types";

export interface Contact {
  /** Ball offset in the player's frame: x toward their right, z toward the net. */
  lx: number;
  lz: number;
}

export function isSwingActive(p: PlayerState): boolean {
  return (
    p.swingKind !== 0 &&
    !p.swingHit &&
    p.swingT >= SWING_ACTIVE_START &&
    p.swingT <= SWING_ACTIVE_END
  );
}

/**
 * Returns the contact offsets if the ball is inside the reach box of the swing.
 *
 * `lag` (seconds) is lag compensation for a remote player: they swung at a
 * ball they saw that long ago, so its approach is rewound by that much.
 */
export function findContact(
  p: PlayerState,
  id: PlayerId,
  ball: BallState,
  lag = 0,
): Contact | null {
  const s = sideOf(id);
  // The ball must be on the player's own side of the net.
  if (ball.z * s < 0) return null;
  if (ball.y > REACH_MAX_Y) return null;
  const lx = (ball.x - p.x) * s;
  const approachSpeed = Math.max(0, ball.vz * s);
  const lz = (ball.z - p.z) * -s + approachSpeed * lag;
  if (lz < REACH_BACK_Z || lz > REACH_FRONT_Z) return null;
  const sx = p.swingKind === FOREHAND ? lx : -lx;
  if (sx < REACH_NEAR_X || sx > REACH_FAR_X) return null;
  return { lx, lz };
}

export interface ShotTarget {
  x: number;
  z: number;
  /** Horizontal speed the shot aims for, before net-clearance adjustment. */
  speed: number;
  minTime: number;
}

const clamp = (v: number, lo: number, hi: number) =>
  Math.max(lo, Math.min(hi, v));

/**
 * Where a swing sends the ball. Held keys aim it; contact timing and stretch
 * add error, so a badly timed wide shot can sail out.
 */
export function chooseTarget(
  p: PlayerState,
  id: PlayerId,
  kind: SwingKind,
  ball: BallState,
  contact: Contact,
  serve: boolean,
): ShotTarget {
  const s = sideOf(id);
  let aimX: number;
  let depth: number;
  let speed: number;
  let minTime: number;

  if (serve) {
    aimX = p.mx * (COURT_W / 4);
    depth = KITCHEN + (HALF_L - KITCHEN) * 0.62;
    speed = SERVE_SPEED;
    minTime = 1.0;
  } else {
    aimX = p.mx * AIM_X;
    if (p.mz > 0) {
      // Drop shot into the kitchen
      depth = KITCHEN * 0.55;
      speed = DROP_SPEED;
      minTime = 0.7;
    } else if (p.mz < 0) {
      // Lob
      depth = HALF_L - 1.0;
      speed = LOB_SPEED;
      minTime = 1.6;
    } else {
      // Drive
      depth = HALF_L - 1.9;
      speed = kind === FOREHAND ? DRIVE_SPEED_FORE : DRIVE_SPEED_BACK;
      minTime = 0.4;
      if (ball.y > SMASH_HEIGHT) speed *= SMASH_BOOST;
    }

    const accuracy = kind === FOREHAND ? 1 : BACKHAND_ERROR_FACTOR;
    const sweetX = kind === FOREHAND ? SWEET_X : -SWEET_X;
    // Ball out in front = early = pulled across the body; behind = pushed wide.
    const timing = clamp((contact.lz - SWEET_Z) / 0.8, -1, 1);
    const stretch = clamp(Math.abs(contact.lx - sweetX) / 0.75, 0, 1);
    aimX += (kind === FOREHAND ? -1 : 1) * timing * TIMING_ERROR_X * accuracy;
    depth += stretch * stretch * STRETCH_ERROR_Z * accuracy * (p.mz > 0 ? 0.4 : 1);
  }

  return { x: aimX * s, z: -s * depth, speed, minTime };
}

/**
 * Sets the ball velocity so that, under gravity and drag, it lands on the
 * target after `T` seconds; the shot is slowed and lifted until it clears the
 * net. `target.speed` is the average horizontal speed aimed for.
 */
export function launchBall(ball: BallState, target: ShotTarget): number {
  const dx = target.x - ball.x;
  const dz = target.z - ball.z;
  const dy = BALL_R - ball.y;
  const dist = Math.hypot(dx, dz);
  const terminal = GRAVITY / DRAG;
  const crossesNet = ball.z * target.z < 0;
  let T = Math.max(dist / target.speed, target.minTime);
  let vx = 0;
  let vy = 0;
  let vz = 0;

  for (let i = 0; i < 80; i++) {
    // Closed form for linear drag: p(T) = p0 + v0 * (1 - e^(-kT)) / k  (+ gravity)
    const span = (1 - Math.exp(-DRAG * T)) / DRAG;
    vx = dx / span;
    vz = dz / span;
    vy = (dy + terminal * T) / span - terminal;
    if (!crossesNet) break;
    const frac = (-ball.z * DRAG) / vz; // 1 - e^(-k t) at the net
    const tNet = -Math.log(1 - frac) / DRAG;
    const yNet = ball.y + ((vy + terminal) * frac) / DRAG - terminal * tNet;
    if (yNet >= NET_H + BALL_R + NET_CLEARANCE) break;
    T += 0.04;
  }

  ball.vx = vx;
  ball.vy = vy;
  ball.vz = vz;
  return Math.hypot(vx, vy, vz);
}
