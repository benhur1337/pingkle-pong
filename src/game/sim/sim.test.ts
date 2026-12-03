import { describe, expect, it } from "vitest";
import {
  BALL_R,
  COUNTDOWN_TIME,
  DT,
  HALF_L,
  HALF_W,
  KITCHEN,
  NET_H,
  PLAYER_MIN_Z,
  POINT_PAUSE,
  SWEET_X,
  SWEET_Z,
} from "./constants";
import { integrateBall } from "./physics";
import { matchWinner } from "./rules";
import { createInitialState, movePlayer, startMatch, step } from "./step";
import { launchBall } from "./swing";
import {
  NO_INPUT,
  sideOf,
  type BallState,
  type GameEvent,
  type GameState,
  type PlayerId,
  type PlayerInput,
  type SwingKind,
} from "./types";

type Inputs = [PlayerInput, PlayerInput];

function freeBall(over: Partial<BallState>): BallState {
  return {
    x: 0, y: 1, z: 3, vx: 0, vy: 0, vz: 0,
    held: false, lastHitBy: 0, bounces: 0, touchedNet: false,
    ...over,
  };
}

function idle(): Inputs {
  return [{ ...NO_INPUT }, { ...NO_INPUT }];
}

/** Steps until `until` is true or the time limit passes, collecting events. */
function run(
  state: GameState,
  inputs: Inputs,
  seconds: number,
  until?: (events: GameEvent[]) => boolean,
): GameEvent[] {
  const all: GameEvent[] = [];
  for (let i = 0; i < Math.round(seconds / DT); i++) {
    const events = step(state, inputs, DT);
    all.push(...events);
    if (until?.(events)) break;
  }
  return all;
}

function press(inputs: Inputs, id: PlayerId, kind: SwingKind) {
  inputs[id] = { ...inputs[id], swingSeq: inputs[id].swingSeq + 1, swingKind: kind };
}

/** A match that has reached the serve phase with player 0 serving. */
function readyToServe(): { state: GameState; inputs: Inputs } {
  const state = createInitialState();
  startMatch(state, 0);
  const inputs = idle();
  run(state, inputs, COUNTDOWN_TIME + 0.1);
  expect(state.phase).toBe("serve");
  return { state, inputs };
}

function serve(state: GameState, inputs: Inputs) {
  press(inputs, state.server, 1);
  const events = run(state, inputs, 0.5, (e) => e.some((x) => x.type === "hit"));
  expect(events.some((e) => e.type === "hit" && e.serve)).toBe(true);
  expect(state.phase).toBe("rally");
}

/** Teleports a player so the ball sits in the sweet spot of the given swing. */
function lineUp(state: GameState, id: PlayerId, kind: SwingKind) {
  const s = sideOf(id);
  const p = state.players[id];
  const sweet = kind === 1 ? SWEET_X : -SWEET_X;
  p.x = state.ball.x - sweet * s;
  p.z = state.ball.z + SWEET_Z * s;
}

describe("ball physics", () => {
  it("bounces off the ground and loses energy", () => {
    const ball = freeBall({ y: 1 });
    let bounce = null;
    for (let i = 0; i < 120 && !bounce; i++) bounce = integrateBall(ball, DT).bounce;
    expect(bounce).not.toBeNull();
    expect(ball.vy).toBeGreaterThan(0);
    let apex = 0;
    for (let i = 0; i < 60; i++) {
      integrateBall(ball, DT);
      apex = Math.max(apex, ball.y);
    }
    expect(apex).toBeGreaterThan(0.3);
    expect(apex).toBeLessThan(0.75);
  });

  it("comes to rest instead of bouncing forever", () => {
    const ball = freeBall({ y: 1, vx: 2 });
    for (let i = 0; i < 60 * 15; i++) integrateBall(ball, DT);
    expect(ball.y).toBeCloseTo(BALL_R, 5);
    expect(ball.vx).toBe(0);
    expect(ball.vy).toBe(0);
  });

  it("is stopped by the net when too low", () => {
    const ball = freeBall({ y: 0.5, z: 1, vz: -10 });
    let net = null;
    for (let i = 0; i < 30 && !net; i++) net = integrateBall(ball, DT).net;
    expect(net).not.toBeNull();
    expect(ball.touchedNet).toBe(true);
    expect(ball.z).toBeGreaterThan(0);
    expect(ball.vz).toBeGreaterThan(0);
  });

  it("passes over the net when high enough", () => {
    const ball = freeBall({ y: NET_H + 0.6, z: 1, vz: -10, vy: 2 });
    let net = null;
    for (let i = 0; i < 30; i++) net = net ?? integrateBall(ball, DT).net;
    expect(net).toBeNull();
    expect(ball.z).toBeLessThan(0);
  });
});

describe("shot solver", () => {
  const cases = [
    { name: "drive", from: { x: 1, y: 0.9, z: 6 }, to: { x: -2, z: -4.8 }, speed: 12.5 },
    { name: "drop", from: { x: 0, y: 0.6, z: 3 }, to: { x: 1, z: -1.2 }, speed: 6.5 },
    { name: "low ball near the net", from: { x: 0, y: 0.2, z: 1 }, to: { x: 0, z: -5 }, speed: 14 },
    { name: "from the other side", from: { x: -1, y: 1.2, z: -6.5 }, to: { x: 2, z: 4 }, speed: 10 },
  ];
  for (const c of cases) {
    it(`lands a ${c.name} on its target and clears the net`, () => {
      const ball = freeBall({ ...c.from });
      launchBall(ball, { ...c.to, speed: c.speed, minTime: 0.4 });
      let bounce = null;
      let net = null;
      for (let i = 0; i < 600 && !bounce; i++) {
        const contacts = integrateBall(ball, DT);
        net = net ?? contacts.net;
        bounce = contacts.bounce;
      }
      expect(net).toBeNull();
      expect(bounce).not.toBeNull();
      expect(bounce!.x).toBeCloseTo(c.to.x, 0);
      expect(Math.abs(bounce!.z - c.to.z)).toBeLessThan(0.25);
    });
  }
});

describe("movement", () => {
  it("moves each player toward the net on forward input, mirrored per side", () => {
    const state = createInitialState();
    const forward: PlayerInput = { ...NO_INPUT, mz: 1 };
    const z0 = state.players[0].z;
    const z1 = state.players[1].z;
    movePlayer(state.players[0], 0, forward, 0.1);
    movePlayer(state.players[1], 1, forward, 0.1);
    expect(state.players[0].z).toBeLessThan(z0);
    expect(state.players[1].z).toBeGreaterThan(z1);
  });

  it("moves right in each player's own view", () => {
    const state = createInitialState();
    const right: PlayerInput = { ...NO_INPUT, mx: 1 };
    movePlayer(state.players[0], 0, right, 0.1);
    movePlayer(state.players[1], 1, right, 0.1);
    expect(state.players[0].x).toBeGreaterThan(0);
    expect(state.players[1].x).toBeLessThan(0);
  });

  it("never lets a player cross the net", () => {
    const state = createInitialState();
    const forward: PlayerInput = { ...NO_INPUT, mz: 1 };
    for (let i = 0; i < 600; i++) {
      movePlayer(state.players[0], 0, forward, DT);
      movePlayer(state.players[1], 1, forward, DT);
    }
    expect(state.players[0].z).toBeCloseTo(PLAYER_MIN_Z);
    expect(state.players[1].z).toBeCloseTo(-PLAYER_MIN_Z);
  });
});

describe("serving", () => {
  it("counts down, then the server serves with a swing", () => {
    const { state, inputs } = readyToServe();
    expect(state.ball.held).toBe(true);
    serve(state, inputs);
    expect(state.hits).toBe(1);
    expect(state.ball.lastHitBy).toBe(0);
  });

  it("lands the serve in the opponent's court beyond the kitchen", () => {
    const { state, inputs } = readyToServe();
    serve(state, inputs);
    const events = run(state, inputs, 3, (e) => e.some((x) => x.type === "bounce"));
    const bounce = events.find((e) => e.type === "bounce");
    expect(bounce).toBeDefined();
    if (bounce?.type !== "bounce") throw new Error("no bounce");
    expect(bounce.z).toBeLessThan(-KITCHEN);
    expect(bounce.z).toBeGreaterThan(-HALF_L);
    expect(Math.abs(bounce.x)).toBeLessThan(HALF_W);
    expect(state.phase).toBe("rally");
  });

  it("keeps the server behind the baseline until the serve", () => {
    const { state, inputs } = readyToServe();
    inputs[0] = { ...inputs[0], mz: 1 };
    const z = state.players[0].z;
    run(state, inputs, 0.5);
    expect(state.players[0].z).toBe(z);
  });

  it("ignores the receiver swinging at a held ball", () => {
    const { state, inputs } = readyToServe();
    press(inputs, 1, 1);
    run(state, inputs, 0.5);
    expect(state.phase).toBe("serve");
  });

  it("auto-serves if the server stalls", () => {
    const { state, inputs } = readyToServe();
    run(state, inputs, 11, (e) => e.some((x) => x.type === "hit"));
    expect(state.phase).toBe("rally");
  });
});

describe("rules", () => {
  it("gives the hitter the point when the ball bounces twice", () => {
    const { state, inputs } = readyToServe();
    serve(state, inputs);
    const events = run(state, inputs, 6, (e) => e.some((x) => x.type === "point"));
    const point = events.find((e) => e.type === "point");
    expect(point).toMatchObject({ winner: 0, reason: "doubleBounce", faultBy: 1 });
    expect(state.score).toEqual([1, 0]);
    expect(state.server).toBe(0);
  });

  it("returns to the serve phase after the point pause", () => {
    const { state, inputs } = readyToServe();
    serve(state, inputs);
    run(state, inputs, 6, (e) => e.some((x) => x.type === "point"));
    expect(state.phase).toBe("point");
    run(state, inputs, POINT_PAUSE + 0.1);
    expect(state.phase).toBe("serve");
    expect(state.ball.held).toBe(true);
  });

  it("lets the receiver return a serve after it bounces", () => {
    const { state, inputs } = readyToServe();
    serve(state, inputs);
    run(state, inputs, 3, (e) => e.some((x) => x.type === "bounce"));
    run(state, inputs, 0.2);
    lineUp(state, 1, 1);
    press(inputs, 1, 1);
    const events = run(state, inputs, 0.4, (e) => e.some((x) => x.type === "hit"));
    expect(events.find((e) => e.type === "hit")).toMatchObject({ by: 1, serve: false });
    expect(state.hits).toBe(2);
    const after = run(state, inputs, 3, (e) => e.some((x) => x.type === "bounce"));
    const bounce = after.find((e) => e.type === "bounce");
    if (bounce?.type !== "bounce") throw new Error("no bounce");
    expect(bounce.z).toBeGreaterThan(0);
    expect(state.phase).toBe("rally");
  });

  it("faults a volleyed return of serve (two-bounce rule)", () => {
    const { state, inputs } = readyToServe();
    serve(state, inputs);
    // Wait until the serve is over the receiver's side and within reach height.
    run(state, inputs, 3, () => state.ball.z < -2.5 && state.ball.y < 1.8);
    expect(state.ball.bounces).toBe(0);
    lineUp(state, 1, 1);
    press(inputs, 1, 1);
    const events = run(state, inputs, 0.4, (e) => e.some((x) => x.type === "point"));
    expect(events.find((e) => e.type === "point")).toMatchObject({
      winner: 0, reason: "twoBounceRule", faultBy: 1,
    });
  });

  function volleySetup(playerZ: number): { state: GameState; inputs: Inputs } {
    const { state, inputs } = readyToServe();
    state.phase = "rally";
    state.hits = 4;
    state.players[0].x = 0;
    state.players[0].z = playerZ;
    state.ball = freeBall({
      x: SWEET_X, y: 1.2, z: playerZ - SWEET_Z, lastHitBy: 1, vz: 0.5, vy: 1,
    });
    press(inputs, 0, 1);
    return { state, inputs };
  }

  it("faults a volley hit while standing in the kitchen", () => {
    const { state, inputs } = volleySetup(1.2);
    const events = run(state, inputs, 0.4, (e) => e.some((x) => x.type === "point"));
    expect(events.find((e) => e.type === "point")).toMatchObject({
      winner: 1, reason: "kitchen", faultBy: 0,
    });
  });

  it("allows a volley from behind the kitchen line", () => {
    const { state, inputs } = volleySetup(KITCHEN + 0.5);
    const events = run(state, inputs, 0.4, (e) => e.some((x) => x.type === "hit"));
    expect(events.find((e) => e.type === "hit")).toMatchObject({ by: 0 });
    expect(state.phase).toBe("rally");
  });

  it("whiffs when the ball is on the wrong side of the paddle", () => {
    const { state, inputs } = volleySetup(KITCHEN + 0.5);
    state.ball.x = -1; // backhand side of player 0
    const events = run(state, inputs, 0.3);
    expect(events.some((e) => e.type === "hit")).toBe(false);
    expect(events.some((e) => e.type === "swing")).toBe(true);
  });

  function landing(over: Partial<BallState>, hits: number) {
    const { state, inputs } = readyToServe();
    state.phase = "rally";
    state.hits = hits;
    state.ball = freeBall({ y: 0.5, vy: -1, lastHitBy: 0, ...over });
    const events = run(state, inputs, 4, (e) => e.some((x) => x.type === "point"));
    return events.find((e) => e.type === "point");
  }

  it("calls a ball out past the baseline", () => {
    expect(landing({ x: 0, z: -(HALF_L + 0.5) }, 3)).toMatchObject({
      winner: 1, reason: "out", faultBy: 0,
    });
  });

  it("calls a ball out wide of the sideline", () => {
    expect(landing({ x: HALF_W + 0.4, z: -3 }, 3)).toMatchObject({
      winner: 1, reason: "out",
    });
  });

  it("counts a ball on the line as in", () => {
    expect(landing({ x: HALF_W, z: -3, vy: -6 }, 3)).toMatchObject({
      winner: 0, reason: "doubleBounce",
    });
  });

  it("faults a serve that lands in the kitchen", () => {
    expect(landing({ x: 0, z: -1 }, 1)).toMatchObject({
      winner: 1, reason: "shortServe", faultBy: 0,
    });
  });

  it("allows a rally shot that lands in the kitchen", () => {
    expect(landing({ x: 0, z: -1, vy: -6 }, 3)).toMatchObject({
      winner: 0, reason: "doubleBounce",
    });
  });

  it("gives the point to the receiver when the ball dies in the net", () => {
    expect(landing({ x: 0, y: 0.4, z: 1, vz: -8, vy: 0 }, 3)).toMatchObject({
      winner: 1, reason: "net", faultBy: 0,
    });
  });
});

describe("scoring", () => {
  it("needs 11 points and a two point lead", () => {
    expect(matchWinner([10, 0])).toBe(-1);
    expect(matchWinner([11, 9])).toBe(0);
    expect(matchWinner([11, 10])).toBe(-1);
    expect(matchWinner([12, 10])).toBe(0);
    expect(matchWinner([13, 15])).toBe(1);
  });

  it("ends the game on match point and can restart", () => {
    const { state, inputs } = readyToServe();
    state.score = [10, 4];
    serve(state, inputs);
    const events = run(state, inputs, 10, (e) => e.some((x) => x.type === "gameOver"));
    expect(events.find((e) => e.type === "gameOver")).toMatchObject({ winner: 0 });
    expect(state.phase).toBe("gameOver");
    expect(state.score).toEqual([11, 4]);
    startMatch(state, 1);
    expect(state.phase).toBe("countdown");
    expect(state.score).toEqual([0, 0]);
    expect(state.server).toBe(1);
  });

  it("hands the serve to the rally winner", () => {
    const { state, inputs } = readyToServe();
    state.phase = "rally";
    state.hits = 3;
    state.ball = freeBall({ x: 0, y: 0.5, z: -(HALF_L + 1), vy: -1, lastHitBy: 0 });
    run(state, inputs, 1, (e) => e.some((x) => x.type === "point"));
    expect(state.score).toEqual([0, 1]);
    expect(state.server).toBe(1);
  });
});

describe("determinism", () => {
  function playScript(): string {
    const state = createInitialState();
    startMatch(state, 0);
    const inputs = idle();
    for (let i = 0; i < 60 * 30; i++) {
      // A fixed pseudo-random script of movement and swings.
      const a = (i * 7919) % 97;
      inputs[0] = { ...inputs[0], mx: (a % 3) - 1, mz: ((a >> 2) % 3) - 1 };
      inputs[1] = { ...inputs[1], mx: ((a >> 1) % 3) - 1, mz: ((a >> 3) % 3) - 1 };
      if (i % 37 === 0) press(inputs, 0, ((i / 37) % 2 === 0 ? 1 : 2) as SwingKind);
      if (i % 41 === 0) press(inputs, 1, ((i / 41) % 2 === 0 ? 2 : 1) as SwingKind);
      step(state, inputs, DT);
    }
    return JSON.stringify(state);
  }

  it("produces the same state from the same inputs", () => {
    const a = playScript();
    expect(playScript()).toBe(a);
    expect(JSON.parse(a).tick).toBe(1800);
  });
});
