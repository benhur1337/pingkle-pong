"use client";

import dynamic from "next/dynamic";
import { useParams, useSearchParams } from "next/navigation";
import { normalizeRoomCode } from "./net/protocol";

// The game needs WebGL, WebRTC and the keyboard: browser only.
const GameClient = dynamic(() => import("./GameClient"), {
  ssr: false,
  loading: () => <Loading />,
});

function Loading() {
  return (
    <div className="flex h-dvh items-center justify-center bg-sky-200 text-lg font-bold text-sky-900">
      Loading court…
    </div>
  );
}

export function PlayRoom() {
  const params = useParams<{ code: string }>();
  const search = useSearchParams();
  const code = normalizeRoomCode(params.code ?? "");
  const role = search.get("host") === "1" ? "host" : "guest";
  const transport = search.get("transport") === "local" ? "local" : "peer";
  if (!code) return <Loading />;
  return <GameClient code={code} role={role} transport={transport} />;
}
