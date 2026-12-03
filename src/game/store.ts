import { create } from "zustand";
import type { ConnectionState } from "./net/session";
import type { Role } from "./net/transport";
import {
  COUNTDOWN_TIME,
  type GameState,
  type Phase,
  type PlayerId,
  type PointResult,
} from "./sim";

export interface HudState {
  role: Role;
  localId: PlayerId;
  code: string;
  connection: ConnectionState;
  phase: Phase;
  score: [number, number];
  server: PlayerId;
  lastPoint: PointResult | null;
  winner: PlayerId | -1;
  /** Seconds left in the pre-serve countdown, 0 when not counting. */
  countdown: number;
  ping: number | null;
}

const initial: HudState = {
  role: "host",
  localId: 0,
  code: "",
  connection: { kind: "connecting" },
  phase: "waiting",
  score: [0, 0],
  server: 0,
  lastPoint: null,
  winner: -1,
  countdown: 0,
  ping: null,
};

export const useHud = create<HudState>(() => initial);

export function resetHud(role: Role, code: string) {
  useHud.setState({ ...initial, role, code, localId: role === "host" ? 0 : 1 });
}

/** Copies the slow-changing parts of the game state into the HUD store. */
export function syncHud(s: GameState) {
  const hud = useHud.getState();
  const countdown =
    s.phase === "countdown" ? Math.ceil(COUNTDOWN_TIME - s.phaseT) : 0;
  if (
    hud.phase === s.phase &&
    hud.score[0] === s.score[0] &&
    hud.score[1] === s.score[1] &&
    hud.server === s.server &&
    hud.winner === s.winner &&
    hud.countdown === countdown &&
    hud.lastPoint?.reason === s.lastPoint?.reason &&
    hud.lastPoint?.winner === s.lastPoint?.winner
  ) {
    return;
  }
  useHud.setState({
    phase: s.phase,
    score: [s.score[0], s.score[1]],
    server: s.server,
    winner: s.winner,
    countdown,
    lastPoint: s.lastPoint ? { ...s.lastPoint } : null,
  });
}
