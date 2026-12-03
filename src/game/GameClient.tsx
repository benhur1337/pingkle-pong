"use client";

import { useEffect, useState } from "react";
import { playEvent, unlockAudio } from "./audio";
import { EventBus } from "./events";
import { attachKeyboard } from "./input/keyboard";
import { GuestSession } from "./net/guest";
import { HostSession } from "./net/host";
import type { Session, SessionCallbacks } from "./net/session";
import type { Role, TransportKind } from "./net/transport";
import { GameCanvas } from "./scene/GameCanvas";
import { createInitialState } from "./sim";
import { resetHud, syncHud, useHud } from "./store";
import { Hud } from "./ui/Hud";
import { RoomOverlay } from "./ui/RoomOverlay";

interface Live {
  session: Session;
  events: EventBus;
}

export default function GameClient({
  code,
  role,
  transport,
}: {
  code: string;
  role: Role;
  transport: TransportKind;
}) {
  const [live, setLive] = useState<Live | null>(null);

  useEffect(() => {
    resetHud(role, code);
    const events = new EventBus();
    const localId = role === "host" ? 0 : 1;
    const callbacks: SessionCallbacks = {
      onEvent: (e) => {
        events.emit(e);
        playEvent(e, localId);
      },
      onState: syncHud,
      onConnection: (connection) => useHud.setState({ connection }),
      onPing: (ping) => useHud.setState({ ping }),
    };
    const session: Session =
      role === "host"
        ? new HostSession(transport, code, callbacks)
        : new GuestSession(transport, code, callbacks);
    const detachKeyboard = attachKeyboard(session, unlockAudio);
    // `?debug=1` exposes the live state for inspection from the console.
    if (new URLSearchParams(window.location.search).has("debug")) {
      (window as unknown as { __pingkle: unknown }).__pingkle = {
        view: () => session.getView(),
      };
    }
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the session is an external resource owned by this effect
    setLive({ session, events });
    return () => {
      detachKeyboard();
      session.dispose();
      setLive(null);
    };
  }, [code, role, transport]);

  const inviteUrl =
    typeof window === "undefined"
      ? ""
      : `${window.location.origin}/play/${code}${transport === "local" ? "?transport=local" : ""}`;

  return (
    <div
      className="relative h-dvh w-full overflow-hidden bg-sky-200"
      onPointerDown={unlockAudio}
    >
      {live && (
        <GameCanvas
          key={`${role}-${code}`}
          session={live.session}
          events={live.events}
          initialView={createInitialState()}
        />
      )}
      <Hud />
      <RoomOverlay inviteUrl={inviteUrl} onRematch={() => live?.session.rematch()} />
    </div>
  );
}
