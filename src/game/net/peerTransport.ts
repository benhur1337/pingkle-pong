import type { DataConnection, PeerError, PeerOptions } from "peerjs";
import type { Msg } from "./protocol";
import type { Role, Transport, TransportHandlers } from "./transport";

/**
 * WebRTC transport via PeerJS. The host registers a peer id derived from the
 * room code; the guest dials it. Only signaling goes through the PeerJS
 * broker, game traffic flows directly between the two browsers.
 */

const roomPeerId = (code: string) => `pingkle-pong-${code}`;

function peerOptions(): PeerOptions {
  const opts: PeerOptions = {};
  const host = process.env.NEXT_PUBLIC_PEER_HOST;
  if (host) {
    opts.host = host;
    opts.port = Number(process.env.NEXT_PUBLIC_PEER_PORT ?? 443);
    opts.path = process.env.NEXT_PUBLIC_PEER_PATH ?? "/";
    opts.secure = process.env.NEXT_PUBLIC_PEER_SECURE !== "false";
  }
  const ice = process.env.NEXT_PUBLIC_ICE_SERVERS;
  if (ice) {
    try {
      opts.config = { iceServers: JSON.parse(ice) };
    } catch {
      console.warn("NEXT_PUBLIC_ICE_SERVERS is not valid JSON; ignoring it");
    }
  }
  return opts;
}

const RETRY_MS = 1500;
const MAX_GUEST_ATTEMPTS = 12;
const MAX_HOST_ID_ATTEMPTS = 4;
const OPEN_TIMEOUT_MS = 12000;

export async function createPeerTransport(
  role: Role,
  code: string,
  handlers: TransportHandlers,
): Promise<Transport> {
  const { Peer, util } = await import("peerjs");
  if (!util.supports.data) {
    queueMicrotask(() =>
      handlers.onStatus({ kind: "failed", reason: "unsupported" }),
    );
    return { send() {}, close() {} };
  }

  let closed = false;
  let conn: DataConnection | null = null;
  let failed = false;
  const timers = new Set<ReturnType<typeof setTimeout>>();

  const later = (fn: () => void, ms: number) => {
    const t = setTimeout(() => {
      timers.delete(t);
      if (!closed) fn();
    }, ms);
    timers.add(t);
  };

  const fail = (reason: "room-full" | "room-not-found" | "room-taken" | "network") => {
    if (closed || failed) return;
    failed = true;
    handlers.onStatus({ kind: "failed", reason });
  };

  const transport: Transport = {
    send(msg) {
      if (conn?.open) conn.send(msg);
    },
    close() {
      closed = true;
      for (const t of timers) clearTimeout(t);
      timers.clear();
      conn?.close();
      peer?.destroy();
    },
  };

  let peer: InstanceType<typeof Peer> | null = null;

  if (role === "host") {
    let idAttempts = 0;
    const open = () => {
      const p = new Peer(roomPeerId(code), peerOptions());
      peer = p;
      p.on("open", () => {
        if (!conn) handlers.onStatus({ kind: "waiting" });
      });
      p.on("connection", (incoming) => {
        if (conn?.open) {
          // One opponent per room.
          incoming.on("open", () => {
            incoming.send({ t: "full" } satisfies Msg);
            later(() => incoming.close(), 500);
          });
          return;
        }
        conn = incoming;
        incoming.on("open", () => handlers.onStatus({ kind: "connected" }));
        incoming.on("data", (data) => handlers.onMessage(data as Msg));
        const lost = () => {
          if (conn !== incoming) return;
          conn = null;
          if (!closed && !failed) handlers.onStatus({ kind: "waiting" });
        };
        incoming.on("close", lost);
        incoming.on("error", lost);
      });
      // Losing the broker does not drop an established game; just re-register.
      p.on("disconnected", () => later(() => !p.destroyed && p.reconnect(), RETRY_MS));
      p.on("error", (err: PeerError<string>) => {
        if (err.type === "unavailable-id") {
          // Either the room is taken, or our own previous page has not been
          // released by the broker yet (e.g. a quick reload).
          p.destroy();
          if (++idAttempts < MAX_HOST_ID_ATTEMPTS) later(open, RETRY_MS);
          else fail("room-taken");
        } else if (["network", "server-error", "socket-error", "socket-closed"].includes(err.type)) {
          if (!conn) fail("network");
        }
      });
    };
    handlers.onStatus({ kind: "connecting" });
    open();
  } else {
    let attempts = 0;
    let everConnected = false;
    const p = new Peer(peerOptions());
    peer = p;

    const dial = () => {
      if (closed || failed) return;
      if (++attempts > MAX_GUEST_ATTEMPTS) {
        fail(everConnected ? "network" : "room-not-found");
        return;
      }
      const c = p.connect(roomPeerId(code), {
        reliable: false,
        serialization: "json",
      });
      conn = c;
      let done = false;
      const retry = () => {
        if (done || conn !== c) return;
        done = true;
        conn = null;
        c.close();
        if (!closed && !failed) {
          handlers.onStatus({ kind: everConnected ? "reconnecting" : "connecting" });
          later(dial, RETRY_MS);
        }
      };
      later(() => !c.open && retry(), OPEN_TIMEOUT_MS);
      c.on("open", () => {
        attempts = 0;
        everConnected = true;
        handlers.onStatus({ kind: "connected" });
      });
      c.on("data", (data) => {
        const msg = data as Msg;
        if (msg.t === "full") {
          done = true;
          fail("room-full");
          return;
        }
        handlers.onMessage(msg);
      });
      c.on("close", retry);
      c.on("error", retry);
    };

    handlers.onStatus({ kind: "connecting" });
    p.on("open", dial);
    p.on("disconnected", () => later(() => !p.destroyed && p.reconnect(), RETRY_MS));
    p.on("error", (err: PeerError<string>) => {
      if (err.type === "peer-unavailable") {
        // The host may still be registering; retry a few times before giving up.
        const c = conn;
        conn = null;
        c?.close();
        if (!everConnected && attempts >= 4) fail("room-not-found");
        else later(dial, RETRY_MS);
      } else if (["network", "server-error", "socket-error", "socket-closed"].includes(err.type)) {
        if (!conn?.open) fail("network");
      }
    });
  }

  return transport;
}
