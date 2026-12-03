import type { Msg } from "./protocol";

export type Role = "host" | "guest";
export type TransportKind = "peer" | "local";

export type FailureReason =
  | "room-full"
  | "room-not-found"
  | "room-taken"
  | "network"
  | "unsupported";

export type TransportStatus =
  | { kind: "connecting" }
  /** Host only: the room is open and nobody has joined yet. */
  | { kind: "waiting" }
  | { kind: "connected" }
  /** Guest only: the link dropped and is being re-established. */
  | { kind: "reconnecting" }
  | { kind: "failed"; reason: FailureReason };

export interface TransportHandlers {
  onMessage(msg: Msg): void;
  onStatus(status: TransportStatus): void;
}

export interface Transport {
  send(msg: Msg): void;
  close(): void;
}

export async function createTransport(
  kind: TransportKind,
  role: Role,
  code: string,
  handlers: TransportHandlers,
): Promise<Transport> {
  if (kind === "local") {
    const { createLocalTransport } = await import("./localTransport");
    return createLocalTransport(role, code, handlers);
  }
  const { createPeerTransport } = await import("./peerTransport");
  return createPeerTransport(role, code, handlers);
}
