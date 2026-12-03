import {
  DT,
  NO_INPUT,
  createInitialState,
  holdBall,
  replayPoint,
  startMatch,
  step,
  otherPlayer,
  type GameState,
  type PlayerInput,
  type SwingKind,
} from "../sim";
import {
  INTERP_DELAY,
  MAX_LAG_COMP,
  SNAPSHOT_EVERY_TICKS,
  STALE_AFTER_MS,
  type Msg,
  type StampedEvent,
} from "./protocol";
import {
  cloneState,
  createTicker,
  type Session,
  type SessionCallbacks,
} from "./session";
import {
  createTransport,
  type Transport,
  type TransportKind,
  type TransportStatus,
} from "./transport";

const EVENT_HISTORY = 40;

/**
 * The host owns the match: it runs the simulation at a fixed rate, applies
 * both players' inputs and streams snapshots to the guest.
 */
export class HostSession implements Session {
  readonly localId = 0 as const;

  private state: GameState = createInitialState();
  private prev: GameState = cloneState(this.state);
  private view: GameState = cloneState(this.state);
  private inputs: [PlayerInput, PlayerInput] = [{ ...NO_INPUT }, { ...NO_INPUT }];
  private transport: Transport | null = null;
  private stopTicker: (() => void) | null = null;
  private disposed = false;

  private acc = 0;
  private lastTime = performance.now();
  private lastStepTime = performance.now();

  private guestConnected = false;
  private guestStalled = false;
  private guestLastSeen = 0;
  private guestAck = 0;
  private guestLag = 0;

  private recentEvents: StampedEvent[] = [];
  private nextEventId = 1;

  constructor(
    kind: TransportKind,
    code: string,
    private cb: SessionCallbacks,
  ) {
    cb.onState(this.state);
    createTransport(kind, "host", code, {
      onMessage: (msg) => this.onMessage(msg),
      onStatus: (status) => this.onStatus(status),
    }).then((t) => {
      if (this.disposed) t.close();
      else this.transport = t;
    });
    this.stopTicker = createTicker(120, () => this.tick());
  }

  private onStatus(status: TransportStatus) {
    if (this.disposed) return;
    const wasConnected = this.guestConnected;
    this.guestConnected = status.kind === "connected";
    if (this.guestConnected && !wasConnected) {
      this.guestLastSeen = performance.now();
      this.guestStalled = false;
      this.guestAck = 0;
      this.inputs[1] = { ...NO_INPUT };
      if (this.state.phase === "waiting" || this.state.phase === "gameOver") {
        startMatch(this.state, 0);
      } else {
        replayPoint(this.state);
      }
      this.cb.onState(this.state);
    }
    this.cb.onConnection(status);
  }

  private onMessage(msg: Msg) {
    if (this.disposed) return;
    switch (msg.t) {
      case "in":
        this.guestLastSeen = performance.now();
        if (msg.seq <= this.guestAck) return; // stale or duplicate
        this.guestAck = msg.seq;
        this.inputs[1] = {
          mx: msg.mx,
          mz: msg.mz,
          swingSeq: msg.sw,
          swingKind: msg.sk,
        };
        this.guestLag = Math.min(
          MAX_LAG_COMP,
          Math.max(0, msg.rtt) / 1000 + INTERP_DELAY,
        );
        break;
      case "ping":
        this.transport?.send({ t: "pong", id: msg.id });
        break;
      case "rematch":
        this.rematch();
        break;
    }
  }

  private tick() {
    if (this.disposed) return;
    const now = performance.now();
    this.acc = Math.min(0.25, this.acc + (now - this.lastTime) / 1000);
    this.lastTime = now;

    if (this.guestConnected) {
      const stalled = now - this.guestLastSeen > STALE_AFTER_MS;
      if (stalled !== this.guestStalled) {
        this.guestStalled = stalled;
        if (stalled) {
          this.inputs[1] = { ...this.inputs[1], mx: 0, mz: 0 };
          this.cb.onConnection({ kind: "stalled" });
        } else {
          replayPoint(this.state);
          this.cb.onConnection({ kind: "connected" });
        }
      }
    }

    while (this.acc >= DT) {
      this.acc -= DT;
      this.stepOnce();
    }
  }

  /** The match only runs while the opponent is present. */
  private get running(): boolean {
    return (
      this.state.phase === "waiting" ||
      (this.guestConnected && !this.guestStalled)
    );
  }

  private stepOnce() {
    const state = this.state;
    copyMotion(this.prev, state);
    this.lastStepTime = performance.now();

    if (this.running) {
      const events = step(state, this.inputs, DT, { lag: [0, this.guestLag] });
      for (const e of events) {
        this.recentEvents.push({ id: this.nextEventId++, e });
        this.cb.onEvent(e);
      }
      if (this.recentEvents.length > EVENT_HISTORY) {
        this.recentEvents.splice(0, this.recentEvents.length - EVENT_HISTORY);
      }
      this.cb.onState(state);
    } else {
      state.tick += 1; // keep snapshots flowing while paused
    }

    if (this.guestConnected && state.tick % SNAPSHOT_EVERY_TICKS === 0) {
      this.transport?.send({
        t: "snap",
        s: state,
        ack: this.guestAck,
        ev: this.recentEvents,
      });
    }
  }

  setMove(mx: number, mz: number) {
    this.inputs[0] = { ...this.inputs[0], mx, mz };
  }

  swing(kind: SwingKind) {
    const input = this.inputs[0];
    this.inputs[0] = { ...input, swingSeq: input.swingSeq + 1, swingKind: kind };
  }

  rematch() {
    if (this.state.phase !== "gameOver") return;
    // The loser of the last game serves first.
    const first = this.state.winner === -1 ? 0 : otherPlayer(this.state.winner);
    startMatch(this.state, first);
    this.cb.onState(this.state);
  }

  getView(): GameState {
    // Blend the last two simulation steps so motion is smooth at any refresh rate.
    const alpha = Math.max(
      0,
      Math.min(1, (performance.now() - this.lastStepTime) / (DT * 1000)),
    );
    const view = this.view;
    const cur = this.state;
    const prev = this.prev;
    // The view keeps its own player and ball objects; never alias live state.
    const players = view.players;
    const b = Object.assign(view.ball, cur.ball);
    Object.assign(view, cur);
    view.players = players;
    lerpPlayer(players[0], prev.players[0], cur.players[0], alpha);
    lerpPlayer(players[1], prev.players[1], cur.players[1], alpha);
    const jump = Math.hypot(cur.ball.x - prev.ball.x, cur.ball.z - prev.ball.z);
    if (jump < 2) {
      b.x = prev.ball.x + (cur.ball.x - prev.ball.x) * alpha;
      b.y = prev.ball.y + (cur.ball.y - prev.ball.y) * alpha;
      b.z = prev.ball.z + (cur.ball.z - prev.ball.z) * alpha;
    }
    view.ball = b;
    holdBall(view);
    return view;
  }

  dispose() {
    this.disposed = true;
    this.stopTicker?.();
    this.transport?.close();
  }
}

function copyMotion(dst: GameState, src: GameState) {
  for (const i of [0, 1] as const) {
    dst.players[i].x = src.players[i].x;
    dst.players[i].z = src.players[i].z;
  }
  dst.ball.x = src.ball.x;
  dst.ball.y = src.ball.y;
  dst.ball.z = src.ball.z;
}

function lerpPlayer<T extends { x: number; z: number }>(
  out: T,
  a: T,
  b: T,
  alpha: number,
): T {
  Object.assign(out, b);
  if (Math.hypot(b.x - a.x, b.z - a.z) < 2) {
    out.x = a.x + (b.x - a.x) * alpha;
    out.z = a.z + (b.z - a.z) * alpha;
  }
  return out;
}
