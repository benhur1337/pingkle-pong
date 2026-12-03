import {
  DT,
  GRAVITY,
  BALL_R,
  NO_INPUT,
  createInitialState,
  holdBall,
  movePlayer,
  updateSwing,
  type GameState,
  type PlayerInput,
  type PlayerState,
  type SwingKind,
} from "../sim";
import {
  INTERP_DELAY,
  STALE_AFTER_MS,
  type Msg,
} from "./protocol";
import { cloneState, type Session, type SessionCallbacks } from "./session";
import {
  createTransport,
  type Transport,
  type TransportKind,
  type TransportStatus,
} from "./transport";

interface Snapshot {
  /** Host simulation time of the snapshot, seconds. */
  t: number;
  s: GameState;
}

interface PendingInput {
  seq: number;
  input: PlayerInput;
}

const MAX_SNAPSHOTS = 30;
const MAX_PENDING = 120;
const SNAP_DISTANCE = 1.5;

/**
 * The guest sends inputs to the host and draws what the host reports:
 * its own paddle is predicted locally so it feels immediate, everything else
 * is interpolated a few frames in the past so it stays smooth.
 */
export class GuestSession implements Session {
  readonly localId = 1 as const;

  private transport: Transport | null = null;
  private disposed = false;
  private connected = false;
  private stalled = false;

  private snapshots: Snapshot[] = [];
  private latest: GameState = createInitialState();
  private view: GameState = cloneState(this.latest);
  /** Estimated (host sim time - local clock), from the fastest packet seen. */
  private clockOffset: number | null = null;
  private lastSnapshotAt = 0;
  private lastEventId = 0;

  private me: PlayerState = { ...this.latest.players[1] };
  // A random starting swing counter, so a rejoining guest never happens to
  // repeat the last value the host saw.
  private input: PlayerInput = {
    ...NO_INPUT,
    swingSeq: Math.floor(Math.random() * 1e6),
  };
  private seq = 0;
  private pending: PendingInput[] = [];
  private acc = 0;
  private lastFrame = performance.now();

  private rtt = 0;
  private pingId = 0;
  private pingSent = new Map<number, number>();
  private pingTimer: ReturnType<typeof setInterval>;

  constructor(
    kind: TransportKind,
    code: string,
    private cb: SessionCallbacks,
  ) {
    cb.onState(this.latest);
    createTransport(kind, "guest", code, {
      onMessage: (msg) => this.onMessage(msg),
      onStatus: (status) => this.onStatus(status),
    }).then((t) => {
      if (this.disposed) t.close();
      else this.transport = t;
    });
    this.pingTimer = setInterval(() => this.heartbeat(), 1000);
  }

  private onStatus(status: TransportStatus) {
    if (this.disposed) return;
    this.connected = status.kind === "connected";
    if (this.connected) {
      this.snapshots = [];
      this.clockOffset = null;
      this.lastSnapshotAt = performance.now();
      this.stalled = false;
      this.lastEventId = 0;
      this.seq = 0;
      this.pending = [];
    }
    this.cb.onConnection(status);
  }

  private heartbeat() {
    if (this.disposed || !this.connected) return;
    const now = performance.now();
    const id = ++this.pingId;
    this.pingSent.set(id, now);
    if (this.pingSent.size > 10) {
      this.pingSent.delete(this.pingSent.keys().next().value!);
    }
    this.transport?.send({ t: "ping", id });

    const stalled = now - this.lastSnapshotAt > STALE_AFTER_MS;
    if (stalled !== this.stalled) {
      this.stalled = stalled;
      this.cb.onConnection({ kind: stalled ? "stalled" : "connected" });
    }
  }

  private onMessage(msg: Msg) {
    if (this.disposed) return;
    if (msg.t === "pong") {
      const sent = this.pingSent.get(msg.id);
      if (sent === undefined) return;
      this.pingSent.delete(msg.id);
      const sample = performance.now() - sent;
      this.rtt = this.rtt === 0 ? sample : this.rtt * 0.7 + sample * 0.3;
      this.cb.onPing(Math.round(this.rtt));
      return;
    }
    if (msg.t !== "snap") return;

    const s = msg.s;
    const newest = this.snapshots[this.snapshots.length - 1];
    const now = performance.now();
    // A tick far behind the newest means the host restarted; accept it.
    if (newest && s.tick <= newest.s.tick && newest.s.tick - s.tick < 600) return;
    if (newest && s.tick < newest.s.tick) {
      this.snapshots = [];
      this.clockOffset = null;
    }

    const t = s.tick * DT;
    const sample = t - now / 1000;
    this.clockOffset =
      this.clockOffset === null
        ? sample
        : Math.max(sample, this.clockOffset - 0.0005);
    this.snapshots.push({ t, s });
    if (this.snapshots.length > MAX_SNAPSHOTS) this.snapshots.shift();
    this.latest = s;
    this.lastSnapshotAt = now;

    for (const { id, e } of msg.ev) {
      if (id > this.lastEventId) {
        this.lastEventId = id;
        this.cb.onEvent(e);
      }
    }

    this.reconcile(s, msg.ack);
    this.cb.onState(s);
  }

  private lockedToBaseline(s: GameState): boolean {
    return (s.phase === "serve" || s.phase === "countdown") && s.server === 1;
  }

  /** Re-applies inputs the host has not seen yet on top of its position. */
  private reconcile(s: GameState, ack: number) {
    while (this.pending.length && this.pending[0].seq <= ack) this.pending.shift();
    const replay: PlayerState = { ...s.players[1] };
    const lock = this.lockedToBaseline(s);
    for (const p of this.pending) movePlayer(replay, 1, p.input, DT, lock);

    const err = Math.hypot(replay.x - this.me.x, replay.z - this.me.z);
    if (err > SNAP_DISTANCE) {
      this.me.x = replay.x;
      this.me.z = replay.z;
    } else {
      this.me.x += (replay.x - this.me.x) * 0.2;
      this.me.z += (replay.z - this.me.z) * 0.2;
    }
  }

  private localTick() {
    const input = { ...this.input };
    updateSwing(this.me, input, DT);
    movePlayer(this.me, 1, input, DT, this.lockedToBaseline(this.latest));
    if (!this.connected) return;
    const seq = ++this.seq;
    this.pending.push({ seq, input });
    if (this.pending.length > MAX_PENDING) this.pending.shift();
    this.transport?.send({
      t: "in",
      seq,
      mx: input.mx,
      mz: input.mz,
      sw: input.swingSeq,
      sk: input.swingKind,
      rtt: this.rtt,
    });
  }

  setMove(mx: number, mz: number) {
    this.input = { ...this.input, mx, mz };
  }

  swing(kind: SwingKind) {
    this.input = {
      ...this.input,
      swingSeq: this.input.swingSeq + 1,
      swingKind: kind,
    };
  }

  rematch() {
    this.transport?.send({ t: "rematch" });
  }

  getView(): GameState {
    const now = performance.now();
    this.acc = Math.min(0.25, this.acc + (now - this.lastFrame) / 1000);
    this.lastFrame = now;
    while (this.acc >= DT) {
      this.acc -= DT;
      this.localTick();
    }

    const view = this.view;
    const latest = this.latest;
    const ball = Object.assign(view.ball, latest.ball);
    const opponent = Object.assign(view.players[0], latest.players[0]);
    const me = Object.assign(view.players[1], latest.players[1]);
    Object.assign(view, latest);
    view.ball = ball;
    view.players = [opponent, me];

    // Own paddle: predicted position and swing.
    me.x = this.me.x;
    me.z = this.me.z;
    me.swingKind = this.me.swingKind;
    me.swingT = this.me.swingT;

    const snaps = this.snapshots;
    if (snaps.length > 0 && this.clockOffset !== null) {
      const t = now / 1000 + this.clockOffset - INTERP_DELAY;
      let i = snaps.length - 1;
      while (i > 0 && snaps[i].t > t) i--;
      const a = snaps[i];
      const b = snaps[Math.min(i + 1, snaps.length - 1)];
      if (a !== b && t >= a.t) {
        const k = Math.min(1, (t - a.t) / (b.t - a.t));
        lerpXZ(opponent, a.s.players[0], b.s.players[0], k);
        opponent.swingKind = a.s.players[0].swingKind;
        opponent.swingT = a.s.players[0].swingT + (t - a.t);
        const jump = Math.hypot(b.s.ball.x - a.s.ball.x, b.s.ball.z - a.s.ball.z);
        if (!a.s.ball.held && !b.s.ball.held && jump < 3) {
          ball.x = a.s.ball.x + (b.s.ball.x - a.s.ball.x) * k;
          ball.y = a.s.ball.y + (b.s.ball.y - a.s.ball.y) * k;
          ball.z = a.s.ball.z + (b.s.ball.z - a.s.ball.z) * k;
        } else {
          Object.assign(ball, b.s.ball);
        }
      } else {
        // Ran out of snapshots: coast the newest one forward briefly.
        const s = a.s;
        const dt = Math.max(0, Math.min(0.15, t - a.t));
        Object.assign(opponent, s.players[0]);
        Object.assign(ball, s.ball);
        if (!s.ball.held && (s.phase === "rally" || s.phase === "point")) {
          ball.x += s.ball.vx * dt;
          ball.z += s.ball.vz * dt;
          ball.y = Math.max(
            BALL_R,
            ball.y + s.ball.vy * dt - 0.5 * GRAVITY * dt * dt,
          );
        }
      }
    }

    holdBall(view);
    return view;
  }

  dispose() {
    this.disposed = true;
    clearInterval(this.pingTimer);
    this.transport?.close();
  }
}

function lerpXZ(
  out: { x: number; z: number },
  a: { x: number; z: number },
  b: { x: number; z: number },
  k: number,
) {
  if (Math.hypot(b.x - a.x, b.z - a.z) > 3) {
    out.x = b.x;
    out.z = b.z;
  } else {
    out.x = a.x + (b.x - a.x) * k;
    out.z = a.z + (b.z - a.z) * k;
  }
}
