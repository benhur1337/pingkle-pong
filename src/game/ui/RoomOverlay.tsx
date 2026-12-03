"use client";

import Link from "next/link";
import { useState } from "react";
import type { FailureReason } from "../net/transport";
import { useHud } from "../store";

const FAILURE_TEXT: Record<FailureReason, { title: string; body: string }> = {
  "room-full": {
    title: "Room is full",
    body: "Two players are already in this room.",
  },
  "room-not-found": {
    title: "Room not found",
    body: "Check the code, and make sure the host still has the game open.",
  },
  "room-taken": {
    title: "Room code already in use",
    body: "Someone else is hosting a room with this code. Create a new one.",
  },
  network: {
    title: "Could not connect",
    body: "The connection service is unreachable, or your network blocks peer-to-peer links.",
  },
  unsupported: {
    title: "Browser not supported",
    body: "This browser cannot open peer-to-peer connections.",
  },
};

function Card({ children }: { children: React.ReactNode }) {
  return (
    <div className="absolute inset-0 flex items-center justify-center bg-slate-900/35 p-4">
      <div className="w-full max-w-md rounded-3xl bg-white p-8 text-center shadow-2xl">
        {children}
      </div>
    </div>
  );
}

function Banner({ children }: { children: React.ReactNode }) {
  return (
    <div className="absolute top-28 left-1/2 -translate-x-1/2 rounded-full bg-amber-400 px-5 py-2 text-sm font-bold text-slate-900 shadow-lg">
      {children}
    </div>
  );
}

function InviteLink({ url }: { url: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard blocked: the link is selectable in the field instead.
    }
  };
  return (
    <div className="mt-5 flex gap-2">
      <input
        readOnly
        value={url}
        data-testid="invite-link"
        onFocus={(e) => e.currentTarget.select()}
        className="min-w-0 flex-1 rounded-xl border border-slate-300 bg-slate-50 px-3 py-2 font-mono text-sm text-slate-700"
      />
      <button
        onClick={copy}
        className="rounded-xl bg-sky-600 px-4 py-2 text-sm font-bold text-white hover:bg-sky-700"
      >
        {copied ? "Copied" : "Copy"}
      </button>
    </div>
  );
}

export function RoomOverlay({
  inviteUrl,
  onRematch,
}: {
  inviteUrl: string;
  onRematch: () => void;
}) {
  const role = useHud((s) => s.role);
  const code = useHud((s) => s.code);
  const connection = useHud((s) => s.connection);
  const phase = useHud((s) => s.phase);
  const countdown = useHud((s) => s.countdown);
  const winner = useHud((s) => s.winner);
  const localId = useHud((s) => s.localId);
  const score = useHud((s) => s.score);

  if (connection.kind === "failed") {
    const text = FAILURE_TEXT[connection.reason];
    return (
      <Card>
        <h2 className="text-2xl font-black text-slate-900">{text.title}</h2>
        <p className="mt-2 text-slate-600">{text.body}</p>
        <Link
          href="/"
          className="mt-6 inline-block rounded-xl bg-sky-600 px-6 py-3 font-bold text-white hover:bg-sky-700"
        >
          Back to lobby
        </Link>
      </Card>
    );
  }

  if (connection.kind === "connecting") {
    return (
      <Card>
        <h2 className="text-2xl font-black text-slate-900">
          {role === "host" ? "Opening room…" : `Joining room ${code}…`}
        </h2>
      </Card>
    );
  }

  if (connection.kind === "waiting") {
    // Host: nobody on the other side (yet, or any more).
    const midMatch = phase !== "waiting";
    return (
      <div className="absolute inset-x-0 top-28 flex justify-center p-4">
        <div className="w-full max-w-md rounded-3xl bg-white/95 p-6 text-center shadow-2xl">
          <h2 className="text-xl font-black text-slate-900">
            {midMatch ? "Opponent disconnected" : "Waiting for an opponent"}
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            {midMatch
              ? "The match is paused. They can rejoin with the same link."
              : "Send this link to a friend. The match starts when they join."}
          </p>
          <div className="mt-3 font-mono text-3xl font-black tracking-[0.3em] text-sky-700">
            {code}
          </div>
          <InviteLink url={inviteUrl} />
        </div>
      </div>
    );
  }

  if (connection.kind === "reconnecting") {
    return <Banner>Connection lost. Reconnecting…</Banner>;
  }

  if (connection.kind === "stalled") {
    return (
      <Banner>
        {role === "host"
          ? "Opponent is not responding. Match paused."
          : "Waiting for the host…"}
      </Banner>
    );
  }

  if (phase === "countdown" && countdown > 0) {
    return (
      <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
        <div
          key={countdown}
          data-testid="countdown"
          className="animate-[ping_0.9s_ease-out_1_reverse] text-9xl font-black text-white drop-shadow-[0_6px_0_rgba(0,0,0,0.3)]"
        >
          {countdown}
        </div>
      </div>
    );
  }

  if (phase === "gameOver" && winner !== -1) {
    const won = winner === localId;
    const mine = score[localId];
    const theirs = score[localId === 0 ? 1 : 0];
    return (
      <Card>
        <h2 className="text-4xl font-black text-slate-900" data-testid="result">
          {won ? "You win!" : "You lose"}
        </h2>
        <p className="mt-2 text-2xl font-bold tabular-nums text-slate-600">
          {mine} – {theirs}
        </p>
        <div className="mt-6 flex justify-center gap-3">
          <button
            onClick={onRematch}
            className="rounded-xl bg-sky-600 px-6 py-3 font-bold text-white hover:bg-sky-700"
          >
            Rematch
          </button>
          <Link
            href="/"
            className="rounded-xl bg-slate-200 px-6 py-3 font-bold text-slate-800 hover:bg-slate-300"
          >
            Leave
          </Link>
        </div>
      </Card>
    );
  }

  return null;
}
