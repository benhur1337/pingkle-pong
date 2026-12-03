import {
  BALL_R,
  BOUNCE_FRICTION,
  BOUNCE_RESTITUTION,
  DRAG,
  GRAVITY,
  NET_H,
  NET_HALF_W,
  ROLL_DECEL,
} from "./constants";
import type { BallState } from "./types";

export interface BallContacts {
  /** Set when the ball struck the ground this step (impact speed, m/s). */
  bounce: { x: number; z: number; speed: number } | null;
  /** Set when the ball struck the net this step. */
  net: { x: number; y: number } | null;
}

/** Advance a free ball by dt, resolving net and ground contact. */
export function integrateBall(ball: BallState, dt: number): BallContacts {
  const contacts: BallContacts = { bounce: null, net: null };
  if (ball.held) return contacts;

  const resting = ball.vy === 0 && ball.y <= BALL_R + 1e-6;
  const z0 = ball.z;
  const x0 = ball.x;
  const y0 = ball.y;

  if (resting) {
    const speed = Math.hypot(ball.vx, ball.vz);
    if (speed > 0) {
      const k = Math.max(0, speed - ROLL_DECEL * dt) / speed;
      ball.vx *= k;
      ball.vz *= k;
    }
    ball.x += ball.vx * dt;
    ball.z += ball.vz * dt;
  } else {
    // Exact integration of gravity plus linear drag over the step, so the
    // path matches the closed form the shot solver uses.
    const decay = Math.exp(-DRAG * dt);
    const reach = (1 - decay) / DRAG;
    const terminal = GRAVITY / DRAG;
    ball.x += ball.vx * reach;
    ball.z += ball.vz * reach;
    ball.y += (ball.vy + terminal) * reach - terminal * dt;
    ball.vx *= decay;
    ball.vz *= decay;
    ball.vy = (ball.vy + terminal) * decay - terminal;
  }

  // Net: a thin wall on the z = 0 plane.
  if (z0 !== 0 && z0 * ball.z <= 0) {
    const t = z0 / (z0 - ball.z);
    const xc = x0 + (ball.x - x0) * t;
    const yc = y0 + (ball.y - y0) * t;
    if (Math.abs(xc) <= NET_HALF_W && yc < NET_H + BALL_R * 0.3) {
      ball.x = xc;
      ball.y = Math.max(yc, BALL_R);
      ball.z = Math.sign(z0) * (BALL_R + 0.01);
      ball.vz *= -0.2;
      ball.vx *= 0.4;
      ball.vy = Math.min(ball.vy, 0) * 0.5;
      ball.touchedNet = true;
      contacts.net = { x: xc, y: yc };
    }
  }

  // Ground
  if (ball.y < BALL_R && ball.vy < 0) {
    const impact = -ball.vy;
    ball.y = BALL_R;
    ball.vx *= BOUNCE_FRICTION;
    ball.vz *= BOUNCE_FRICTION;
    const up = impact * BOUNCE_RESTITUTION;
    ball.vy = up < 0.8 ? 0 : up;
    contacts.bounce = { x: ball.x, z: ball.z, speed: impact };
  }

  return contacts;
}
