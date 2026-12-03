import {
  AUTO_SERVE_TIME,
  COUNTDOWN_TIME,
  COURT_W,
  HALF_L,
  HALF_W,
  PADDLE_Y,
  PLAYER_MIN_Z,
  PLAYER_SPEED,
  POINT_PAUSE,
  RUNOFF_X,
  RUNOFF_Z,
  SERVE_Z,
  SWING_LOCK,
  SWING_MOVE_FACTOR,
} from "./constants";
import { integrateBall } from "./physics";
import { judgeBounce, judgeHit, matchWinner } from "./rules";
import { chooseTarget, findContact, isSwingActive, launchBall } from "./swing";
import {
  FOREHAND,
  sideOf,
  type BallState,
  type GameEvent,
  type GameState,
  type PlayerId,
  type PlayerInput,
  type PlayerState,
  type PointResult,
  type StepOptions,
} from "./types";

const PLAYER_IDS: PlayerId[] = [0, 1];

function createPlayer(id: PlayerId): PlayerState {
  return {
    x: 0,
    z: sideOf(id) * (HALF_L - 0.5),
    mx: 0,
    mz: 0,
    swingKind: 0,
    swingT: 0,
    swingHit: false,
    lastSwingSeq: 0,
  };
}

function createBall(): BallState {
  return {
    x: 0,
    y: PADDLE_Y,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    held: true,
    lastHitBy: -1,
    bounces: 0,
    touchedNet: false,
  };
}

export function createInitialState(): GameState {
  const state: GameState = {
    tick: 0,
    phase: "waiting",
    phaseT: 0,
    players: [createPlayer(0), createPlayer(1)],
    ball: createBall(),
    score: [0, 0],
    server: 0,
    hits: 0,
    lastPoint: null,
    winner: -1,
  };
  holdBall(state);
  return state;
}

/** Start (or restart) a match: scores reset and a countdown begins. */
export function startMatch(state: GameState, firstServer: PlayerId = 0): void {
  state.score = [0, 0];
  state.server = firstServer;
  state.winner = -1;
  state.lastPoint = null;
  setUpServe(state);
  state.phase = "countdown";
  state.phaseT = 0;
}

/** Abandon the current rally and replay the point (e.g. after a reconnect). */
export function replayPoint(state: GameState): void {
  if (state.phase === "rally" || state.phase === "serve") {
    setUpServe(state);
    state.phase = "countdown";
    state.phaseT = 0;
  }
}

function setUpServe(state: GameState): void {
  const server = state.server;
  // Like pickleball: serve from the right on even scores, the left on odd.
  const fromRight = state.score[server] % 2 === 0;
  for (const id of PLAYER_IDS) {
    const p = state.players[id];
    const s = sideOf(id);
    p.z = s * SERVE_Z;
    p.x = id === server ? (fromRight ? 1 : -1) * s * (COURT_W / 4) : 0;
    p.swingKind = 0;
    p.swingT = 0;
    p.swingHit = false;
  }
  state.ball = createBall();
  state.hits = 0;
  holdBall(state);
}

/** Keeps a held ball floating just in front of the server's paddle. */
export function holdBall(state: GameState): void {
  const ball = state.ball;
  if (!ball.held) return;
  const p = state.players[state.server];
  const s = sideOf(state.server);
  ball.x = p.x;
  ball.y = PADDLE_Y;
  ball.z = p.z - s * 0.45;
  ball.vx = ball.vy = ball.vz = 0;
}

/** Movement only. Shared with the guest's client-side prediction. */
export function movePlayer(
  p: PlayerState,
  id: PlayerId,
  input: PlayerInput,
  dt: number,
  lockZ = false,
): void {
  const s = sideOf(id);
  let mx = Math.max(-1, Math.min(1, input.mx));
  let mz = Math.max(-1, Math.min(1, input.mz));
  p.mx = mx;
  p.mz = mz;
  if (lockZ) mz = 0;
  const len = Math.hypot(mx, mz);
  if (len > 1) {
    mx /= len;
    mz /= len;
  }
  const speed = PLAYER_SPEED * (p.swingKind !== 0 ? SWING_MOVE_FACTOR : 1);
  p.x += mx * s * speed * dt;
  p.z += mz * -s * speed * dt;
  const maxX = HALF_W + RUNOFF_X;
  p.x = Math.max(-maxX, Math.min(maxX, p.x));
  const depth = Math.max(PLAYER_MIN_Z, Math.min(HALF_L + RUNOFF_Z, p.z * s));
  p.z = depth * s;
}

/** Swing timers and new swing requests. Shared with guest prediction. */
export function updateSwing(
  p: PlayerState,
  input: PlayerInput,
  dt: number,
): boolean {
  if (p.swingKind !== 0) {
    p.swingT += dt;
    if (p.swingT >= SWING_LOCK) {
      p.swingKind = 0;
      p.swingT = 0;
      p.swingHit = false;
    }
  }
  if (input.swingSeq !== p.lastSwingSeq) {
    p.lastSwingSeq = input.swingSeq;
    if (p.swingKind === 0 && input.swingKind !== 0) {
      p.swingKind = input.swingKind;
      p.swingT = 0;
      p.swingHit = false;
      return true;
    }
  }
  return false;
}

function awardPoint(
  state: GameState,
  result: PointResult,
  events: GameEvent[],
): void {
  state.score[result.winner] += 1;
  state.lastPoint = result;
  state.server = result.winner; // rally scoring: the winner serves next
  state.phase = "point";
  state.phaseT = 0;
  events.push({ type: "point", ...result });
  const winner = matchWinner(state.score);
  if (winner !== -1) state.winner = winner;
}

function tryHit(
  state: GameState,
  id: PlayerId,
  events: GameEvent[],
  lag: number,
): void {
  const p = state.players[id];
  const ball = state.ball;
  if (!isSwingActive(p)) return;
  if (ball.held && id !== state.server) return;
  if (!ball.held && ball.lastHitBy === id) return; // no double hits
  const contact = findContact(p, id, ball, lag);
  if (!contact) return;

  p.swingHit = true;
  const fault = judgeHit(state, id);
  if (fault) {
    awardPoint(state, fault, events);
    return;
  }

  const serve = ball.held;
  const kind = p.swingKind;
  const target = chooseTarget(p, id, kind, ball, contact, serve);
  ball.held = false;
  const speed = launchBall(ball, target);
  ball.lastHitBy = id;
  ball.bounces = 0;
  ball.touchedNet = false;
  state.hits += 1;
  if (serve) {
    state.phase = "rally";
    state.phaseT = 0;
  }
  events.push({
    type: "hit",
    by: id,
    kind,
    serve,
    x: ball.x,
    y: ball.y,
    z: ball.z,
    speed,
  });
}

/**
 * Advance the game by one fixed step. Mutates the state and returns what
 * happened, for sound and visual effects. Deterministic: no randomness.
 */
export function step(
  state: GameState,
  inputs: readonly [PlayerInput, PlayerInput],
  dt: number,
  opts: StepOptions = {},
): GameEvent[] {
  const events: GameEvent[] = [];
  state.tick += 1;
  state.phaseT += dt;

  const serving = state.phase === "serve" || state.phase === "countdown";
  for (const id of PLAYER_IDS) {
    const p = state.players[id];
    const started = updateSwing(p, inputs[id], dt);
    if (started) events.push({ type: "swing", by: id, kind: p.swingKind });
    // The server stays behind the baseline until the ball is struck.
    movePlayer(p, id, inputs[id], dt, serving && id === state.server);
  }

  switch (state.phase) {
    case "waiting":
    case "gameOver":
      holdBall(state);
      break;

    case "countdown":
      holdBall(state);
      if (state.phaseT >= COUNTDOWN_TIME) {
        state.phase = "serve";
        state.phaseT = 0;
      }
      break;

    case "serve": {
      holdBall(state);
      const server = state.players[state.server];
      if (state.phaseT >= AUTO_SERVE_TIME && server.swingKind === 0) {
        server.swingKind = FOREHAND;
        server.swingT = 0;
        server.swingHit = false;
        events.push({ type: "swing", by: state.server, kind: FOREHAND });
      }
      tryHit(state, state.server, events, 0);
      break;
    }

    case "rally": {
      const contacts = integrateBall(state.ball, dt);
      if (contacts.net) events.push({ type: "net", ...contacts.net });
      if (contacts.bounce) {
        events.push({ type: "bounce", ...contacts.bounce });
        const result = judgeBounce(state, contacts.bounce.x, contacts.bounce.z);
        if (result) {
          if (result.reason === "out" && state.ball.touchedNet) {
            result.reason = "net";
          }
          awardPoint(state, result, events);
          break;
        }
        state.ball.bounces += 1;
      }
      for (const id of PLAYER_IDS) {
        if (state.phase !== "rally") break;
        tryHit(state, id, events, opts.lag?.[id] ?? 0);
      }
      break;
    }

    case "point": {
      // Let the ball keep bouncing while the point is announced.
      const contacts = integrateBall(state.ball, dt);
      if (contacts.bounce) events.push({ type: "bounce", ...contacts.bounce });
      if (state.phaseT >= POINT_PAUSE) {
        if (state.winner !== -1) {
          state.phase = "gameOver";
          state.phaseT = 0;
          events.push({ type: "gameOver", winner: state.winner });
        } else {
          setUpServe(state);
          state.phase = "serve";
          state.phaseT = 0;
        }
      }
      break;
    }
  }

  return events;
}
