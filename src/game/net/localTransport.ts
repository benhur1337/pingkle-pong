import type { Msg } from "./protocol";
import type { Role, Transport, TransportHandlers } from "./transport";

/**
 * Same-browser transport over BroadcastChannel: open the host and guest in two
 * tabs with `?transport=local`. Used for offline play-testing and the automated
 * end-to-end test, where no signaling server is reachable.
 */

type Envelope =
  | { c: "hello"; from: string }
  | { c: "welcome"; from: string; to: string }
  | { c: "full"; from: string; to: string }
  | { c: "bye"; from: string }
  | { c: "msg"; from: string; to: string; m: Msg };

export function createLocalTransport(
  role: Role,
  code: string,
  handlers: TransportHandlers,
): Transport {
  const channel = new BroadcastChannel(`pingkle-pong-${code}`);
  const me = `${role}-${Math.random().toString(36).slice(2, 10)}`;
  let peer: string | null = null;
  let closed = false;
  let helloTimer: ReturnType<typeof setInterval> | null = null;
  let everConnected = false;

  const post = (e: Envelope) => {
    if (!closed) channel.postMessage(e);
  };

  const startHello = () => {
    if (helloTimer) return;
    post({ c: "hello", from: me });
    helloTimer = setInterval(() => post({ c: "hello", from: me }), 500);
  };
  const stopHello = () => {
    if (helloTimer) clearInterval(helloTimer);
    helloTimer = null;
  };

  channel.onmessage = (ev: MessageEvent<Envelope>) => {
    const e = ev.data;
    if (closed || !e || e.from === me) return;
    switch (e.c) {
      case "hello":
        if (role !== "host") return;
        if (peer && peer !== e.from) {
          post({ c: "full", from: me, to: e.from });
          return;
        }
        if (!peer) {
          peer = e.from;
          handlers.onStatus({ kind: "connected" });
        }
        post({ c: "welcome", from: me, to: e.from });
        break;
      case "welcome":
        if (role !== "guest" || e.to !== me || peer) return;
        peer = e.from;
        everConnected = true;
        stopHello();
        handlers.onStatus({ kind: "connected" });
        break;
      case "full":
        if (role !== "guest" || e.to !== me) return;
        stopHello();
        handlers.onStatus({ kind: "failed", reason: "room-full" });
        break;
      case "bye":
        if (e.from !== peer) return;
        peer = null;
        if (role === "host") {
          handlers.onStatus({ kind: "waiting" });
        } else {
          handlers.onStatus({ kind: "reconnecting" });
          startHello();
        }
        break;
      case "msg":
        if (e.to === me && e.from === peer) handlers.onMessage(e.m);
        break;
    }
  };

  const onPageHide = () => post({ c: "bye", from: me });
  window.addEventListener("pagehide", onPageHide);

  // Report the initial status after the caller has stored the transport.
  queueMicrotask(() => {
    if (closed) return;
    if (role === "host") {
      handlers.onStatus({ kind: "waiting" });
    } else {
      handlers.onStatus({ kind: everConnected ? "reconnecting" : "connecting" });
      startHello();
    }
  });

  return {
    send(m) {
      if (peer) post({ c: "msg", from: me, to: peer, m });
    },
    close() {
      if (closed) return;
      post({ c: "bye", from: me });
      closed = true;
      stopHello();
      window.removeEventListener("pagehide", onPageHide);
      channel.close();
    },
  };
}
