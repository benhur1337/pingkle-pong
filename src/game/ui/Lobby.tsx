"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { CODE_LENGTH, makeRoomCode, normalizeRoomCode } from "../net/protocol";

export function Lobby() {
  const router = useRouter();
  const [code, setCode] = useState("");

  // `?transport=local` on the lobby carries through to the room (two-tab play).
  const extra = () =>
    new URLSearchParams(window.location.search).get("transport") === "local"
      ? "transport=local"
      : "";

  const create = () => {
    const q = ["host=1", extra()].filter(Boolean).join("&");
    router.push(`/play/${makeRoomCode()}?${q}`);
  };

  const join = (e: React.FormEvent) => {
    e.preventDefault();
    if (code.length < CODE_LENGTH) return;
    const q = extra();
    router.push(`/play/${code}${q ? `?${q}` : ""}`);
  };

  return (
    <main className="flex min-h-dvh flex-col items-center justify-center bg-gradient-to-b from-sky-300 to-emerald-200 p-6">
      <div className="w-full max-w-md">
        <h1 className="text-center text-6xl leading-none font-black tracking-tight text-white drop-shadow-[0_4px_0_rgba(15,60,110,0.45)]">
          PINGKLE
          <br />
          PONG
        </h1>
        <p className="mt-4 text-center font-semibold text-sky-950/80">
          1v1 pickleball with ping-pong pace. First to 11, win by 2.
        </p>

        <div className="mt-8 rounded-3xl bg-white p-6 shadow-xl">
          <button
            onClick={create}
            className="w-full rounded-2xl bg-orange-500 py-4 text-xl font-black text-white shadow-[0_4px_0_#c2410c] transition hover:bg-orange-400 active:translate-y-1 active:shadow-none"
          >
            Create a room
          </button>

          <div className="my-5 flex items-center gap-3 text-xs font-bold tracking-widest text-slate-400 uppercase">
            <span className="h-px flex-1 bg-slate-200" />
            or join one
            <span className="h-px flex-1 bg-slate-200" />
          </div>

          <form onSubmit={join} className="flex gap-2">
            <input
              value={code}
              onChange={(e) => setCode(normalizeRoomCode(e.target.value))}
              placeholder="Room code"
              aria-label="Room code"
              autoCapitalize="characters"
              autoComplete="off"
              spellCheck={false}
              className="min-w-0 flex-1 rounded-2xl border-2 border-slate-200 px-4 py-3 text-center font-mono text-xl font-bold tracking-[0.3em] text-slate-900 uppercase placeholder:text-base placeholder:font-semibold placeholder:tracking-normal placeholder:text-slate-400 placeholder:normal-case focus:border-sky-500 focus:outline-none"
            />
            <button
              type="submit"
              disabled={code.length < CODE_LENGTH}
              className="rounded-2xl bg-sky-600 px-6 py-3 text-lg font-black text-white shadow-[0_4px_0_#075985] transition hover:bg-sky-500 active:translate-y-1 active:shadow-none disabled:cursor-not-allowed disabled:bg-slate-300 disabled:shadow-none"
            >
              Join
            </button>
          </form>
        </div>

        <dl className="mt-6 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 rounded-2xl bg-white/60 px-5 py-4 text-sm text-sky-950">
          <dt className="font-mono font-bold">W A S D</dt>
          <dd>Move</dd>
          <dt className="font-mono font-bold">P</dt>
          <dd>Forehand swing (your right side)</dd>
          <dt className="font-mono font-bold">O</dt>
          <dd>Backhand swing (your left side)</dd>
        </dl>
      </div>
    </main>
  );
}
