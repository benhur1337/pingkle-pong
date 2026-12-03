import { describe, expect, it } from "vitest";
import { DT, HALF_L, SWEET_X, SWEET_Z } from "./constants";
import { integrateBall } from "./physics";
import { createInitialState, startMatch, step } from "./step";
import { findContact } from "./swing";
import {
  NO_INPUT,
  sideOf,
  type GameEvent,
  type GameState,
  type PlayerId,
  type PlayerInput,
} from "./types";

/**
 * A simple scripted player that only uses what a human has: movement keys and
 * the two swing keys. It checks that the tuning is playable: shots can be
 * reached and returned, and rallies end for sensible reasons.
 */
const plan = [{ x: 0, z: 0 }, { x: 0, z: 0 }];

function botInput(state: GameState, id: PlayerId, prev: PlayerInput, aim: number): PlayerInput {
  const s = sideOf(id);
  const p = state.players[id];
  const ball = state.ball;
  const input: PlayerInput = { ...prev, mx: 0, mz: 0 };

  if (ball.held) {
    if (state.phase === "serve" && state.server === id && state.phaseT > 0.3) {
      input.swingSeq += 1;
      input.swingKind = 1;
    }
    return input;
  }

  let targetX = 0;
  let targetZ = s * (HALF_L + 0.6);
  const incoming = ball.lastHitBy !== id && state.phase === "rally";
  // Human-like imperfection that differs from shot to shot (but is repeatable).
  const sloppy = Math.sin(state.hits * 2.4 + id * 1.3 + state.score[0]);
  const timing = Math.sin(state.hits * 1.7 + id * 0.6 + state.score[1] * 2);
  if (incoming) {
    // Before the bounce, run to where the ball will be shortly after it.
    // Once it has bounced, hold that spot and let the ball arrive.
    if (ball.bounces === 0) {
      const ghost = { ...ball };
      let sinceBounce = -1;
      for (let i = 0; i < 300; i++) {
        const c = integrateBall(ghost, DT);
        if (c.bounce && sinceBounce < 0) sinceBounce = 0;
        else if (sinceBounce >= 0) sinceBounce += DT;
        if (sinceBounce > 0.25) break;
      }
      plan[id] = {
        x: ghost.x - (SWEET_X + 0.8 * sloppy) * s,
        z: ghost.z + SWEET_Z * s,
      };
    }
    targetX = plan[id].x;
    targetZ = plan[id].z;

    const contact = findContact({ ...p, swingKind: 1 }, id, ball);
    // Swing a little early or late depending on the shot.
    if (contact && ball.bounces > 0 && p.swingKind === 0 && contact.lz < 0.6 + 0.5 * timing) {
      input.swingSeq += 1;
      input.swingKind = 1;
      input.mx = aim; // aim while hitting
      return input;
    }
  }

  const dx = (targetX - p.x) * s;
  const dz = (targetZ - p.z) * -s;
  if (Math.abs(dx) > 0.12) input.mx = Math.sign(dx);
  if (Math.abs(dz) > 0.12) input.mz = Math.sign(dz);
  return input;
}

function playMatch(seconds: number) {
  const state = createInitialState();
  startMatch(state, 0);
  const inputs: [PlayerInput, PlayerInput] = [{ ...NO_INPUT }, { ...NO_INPUT }];
  const events: GameEvent[] = [];
  const rallies: number[] = [];
  for (let i = 0; i < seconds / DT && state.phase !== "gameOver"; i++) {
    // Vary the aim over time so the bots move each other around.
    const aim0 = Math.sign(Math.sin(i * 0.013));
    const aim1 = Math.sign(Math.sin(i * 0.021 + 1));
    inputs[0] = botInput(state, 0, inputs[0], aim0);
    inputs[1] = botInput(state, 1, inputs[1], aim1);
    const hitsBefore = state.hits;
    const out = step(state, inputs, DT);
    events.push(...out);
    if (out.some((e) => e.type === "point")) rallies.push(hitsBefore);
  }
  if (process.env.RALLY_STATS) {
    const reasons: Record<string, number> = {};
    for (const e of events) if (e.type === "point") reasons[e.reason] = (reasons[e.reason] ?? 0) + 1;
    console.info({ score: state.score, rallies, reasons, seconds: state.tick / 60 });
  }
  return { state, events, rallies };
}

describe("playability (bot vs bot)", () => {
  const { state, events, rallies } = playMatch(600);

  it("finishes a full game to 11", () => {
    expect(state.phase).toBe("gameOver");
    expect(Math.max(...state.score)).toBeGreaterThanOrEqual(11);
  });

  it("sustains real rallies", () => {
    const longest = Math.max(...rallies);
    const average = rallies.reduce((a, b) => a + b, 0) / rallies.length;
    expect(longest).toBeGreaterThanOrEqual(6);
    expect(average).toBeGreaterThanOrEqual(3);
  });

  it("returns land in the opponent's court most of the time", () => {
    const hits = events.filter((e) => e.type === "hit").length;
    const outs = events.filter(
      (e) => e.type === "point" && (e.reason === "out" || e.reason === "net"),
    ).length;
    expect(outs / hits).toBeLessThan(0.25);
  });
});
